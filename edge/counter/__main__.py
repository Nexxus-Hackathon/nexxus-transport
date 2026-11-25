"""Linha de comando do contador: python3 -m counter --help"""
from __future__ import annotations

import argparse
import logging
import os
import signal
import sys
import time
from typing import List, Optional, Sequence

from .aggregate import Aggregator
from .line import LineCounter
from .pipeline import CounterPipeline
from .sources import SyntheticSource, VideoSource
from .store import PENDING, REJECTED, EventStore
from .tracker import Box, CentroidTracker, Track
from .uploader import UploadLoop, Uploader

log = logging.getLogger("counter")


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="counter",
        description="Counts people crossing a line in front of the bus door and sends the numbers to the API. "
        "Images never leave the device.",
    )
    parser.add_argument("--source", default="0", help='camera number or device (0, /dev/video1), a video file, or "synthetic" (default: 0)')
    parser.add_argument("--model", help="TensorFlow Lite detection model (not needed with --source synthetic)")
    parser.add_argument("--threshold", type=float, default=0.5, help="minimum detection score, 0 to 1 (default: 0.5)")
    parser.add_argument("--edgetpu", choices=("auto", "on", "off"), default="auto", help="use the Edge TPU accelerator (default: auto, by model file name)")

    parser.add_argument("--api", help="API address, for example http://192.168.0.10:3000/api. Without it, only counts and stores")
    parser.add_argument("--vehicle", default="bus-1", help="vehicle id registered in the API (default: bus-1)")
    parser.add_argument("--token", default=os.environ.get("COUNTER_TOKEN", ""), help="counter token (default: the COUNTER_TOKEN environment variable)")
    parser.add_argument("--db", default="counter.db", help="file of the offline queue (default: counter.db)")

    parser.add_argument("--line", type=float, default=0.5, help="position of the counting line, 0 to 1 (default: 0.5)")
    parser.add_argument("--axis", choices=("x", "y"), default="y", help="y: horizontal line; x: vertical line (default: y)")
    parser.add_argument("--inside", choices=("after", "before"), default="after", help="side of the bus interior: after = below or right of the line (default: after)")
    parser.add_argument("--margin", type=float, default=0.05, help="half width of the band around the line (default: 0.05)")
    parser.add_argument("--max-distance", type=float, default=0.2, help="how far a person may move between two frames, 0 to 1 (default: 0.2)")
    parser.add_argument("--max-missed", type=int, default=8, help="frames a person may go undetected before being forgotten (default: 8)")

    parser.add_argument("--window", type=float, default=5.0, help="seconds of crossings grouped into one event (default: 5)")
    parser.add_argument("--heartbeat", type=float, default=120.0, help="seconds between sign-of-life events when nobody crosses (default: 120)")

    parser.add_argument("--fast", action="store_true", help="read a video file as fast as possible instead of at its own pace")
    parser.add_argument("--loop", action="store_true", help="restart the video file when it ends")
    parser.add_argument("--people", type=int, help="with --source synthetic: stop after this many people")
    parser.add_argument("--seed", type=int, default=1, help="with --source synthetic: random seed (default: 1)")
    parser.add_argument("--preview", help="calibration only: saves one annotated frame per second to this file. The image stays on the device")
    parser.add_argument("--verbose", action="store_true", help="log every event")
    args = parser.parse_args(argv)

    if args.source != "synthetic" and not args.model:
        parser.error("--model is required unless --source is synthetic")
    return args


def _save_preview(path: str, frame, boxes: Sequence[Box], tracks: Sequence[Track], line: LineCounter) -> None:
    """Desenha a linha, a faixa e as pessoas no quadro e grava no disco, para acertar a posição da linha."""
    import cv2

    height, width = frame.shape[:2]
    image = frame.copy()
    for offset, color in ((0.0, (0, 200, 255)), (-line.margin, (120, 120, 120)), (line.margin, (120, 120, 120))):
        value = line.position + offset
        if line.axis == "y":
            cv2.line(image, (0, int(value * height)), (width, int(value * height)), color, 2 if offset == 0 else 1)
        else:
            cv2.line(image, (int(value * width), 0), (int(value * width), height), color, 2 if offset == 0 else 1)
    for x1, y1, x2, y2 in boxes:
        cv2.rectangle(image, (int(x1 * width), int(y1 * height)), (int(x2 * width), int(y2 * height)), (0, 220, 0), 2)
    for track in tracks:
        point = (int(track.position[0] * width), int(track.position[1] * height))
        cv2.circle(image, point, 4, (0, 0, 255), -1)
        cv2.putText(image, str(track.id), (point[0] + 6, point[1] - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 2)
    text = "in %d  out %d" % (line.boarded, line.alighted)
    cv2.putText(image, text, (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
    # grava com outro nome e troca, para quem estiver olhando nunca abrir um arquivo pela metade
    root, extension = os.path.splitext(path)
    temporary = root + ".tmp" + (extension or ".jpg")
    cv2.imwrite(temporary, image)
    os.replace(temporary, path)


def run(args: argparse.Namespace) -> int:
    line = LineCounter(args.line, args.axis, args.inside, args.margin)
    store = EventStore(args.db)
    pipeline = CounterPipeline(
        CentroidTracker(args.max_distance, args.max_missed), line, Aggregator(args.window, args.heartbeat), store
    )

    detector = None
    if args.source == "synthetic":
        source = SyntheticSource(args.axis, args.inside, people=args.people, seed=args.seed, fast=args.fast)
        log.info("Source: synthetic people (no camera, no model).")
    else:
        from .detector import PersonDetector

        detector = PersonDetector(args.model, args.threshold, args.edgetpu)
        source = VideoSource(args.source, fast=args.fast, loop=args.loop)
        log.info(
            "Source: %s. Model: %s (%s, %s).",
            args.source,
            os.path.basename(args.model),
            detector.runtime,
            "Edge TPU" if detector.accelerated else "CPU",
        )

    upload = None  # type: Optional[UploadLoop]
    if args.api:
        upload = UploadLoop(Uploader(args.api, args.vehicle, args.token), args.db)
        upload.start()
        log.info("Sending to %s as %s. Queue: %s (%d pending).", args.api, args.vehicle, args.db, store.count(PENDING))
    else:
        log.info("No --api: counting and storing only. Queue: %s.", args.db)

    def stop(_signal, _frame):
        raise KeyboardInterrupt()

    # o systemd para o serviço com SIGTERM: tratar como Ctrl+C fecha o último evento antes de sair
    signal.signal(signal.SIGTERM, stop)

    started = time.monotonic()
    last_status = started
    last_preview = 0.0
    try:
        for frame in source.frames():
            boxes = frame if detector is None else detector.detect(frame)  # type: List[Box]
            tracks, event = pipeline.process(boxes)
            if event is not None and (args.verbose or event["boarded"] or event["alighted"]):
                log.info("Event: %s in, %s out.", event["boarded"], event["alighted"])
            now = time.monotonic()
            if args.preview and detector is not None and now - last_preview >= 1.0:
                _save_preview(args.preview, frame, boxes, tracks, line)
                last_preview = now
            if now - last_status >= 10.0:
                log.info(
                    "%d frames (%.1f per second), %d people in view, total %d in and %d out, %d events waiting to be sent.",
                    pipeline.frames,
                    pipeline.frames / (now - started),
                    len(tracks),
                    line.boarded,
                    line.alighted,
                    store.count(PENDING),
                )
                last_status = now
    except KeyboardInterrupt:
        log.info("Stopping.")
    finally:
        pipeline.finish()
        source.close()
        if upload is not None:
            upload.stop()
            upload.join(timeout=15)

    pending = store.count(PENDING)
    rejected = store.count(REJECTED)
    log.info(
        "Done: %d frames, %d in, %d out. %s",
        pipeline.frames,
        line.boarded,
        line.alighted,
        "Nothing is waiting to be sent." if args.api and pending == 0 else "%d events are in the queue for the next run." % pending,
    )
    if rejected:
        log.warning("%d events in %s were refused by the API as invalid and set aside.", rejected, args.db)
    store.close()
    return 0


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
