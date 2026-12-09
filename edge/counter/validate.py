"""Mede o erro da contagem automática contra contagens feitas à mão em vídeos gravados: python3 -m counter.validate --help

O detector roda uma vez por vídeo e só os números das caixas ficam em disco (nunca imagem). A contagem é refeita a
partir das caixas, com o mesmo rastreador, a mesma linha e o mesmo CounterPipeline do contador, então dá para mudar a
linha e repetir a conta sem gravar de novo e sem detectar de novo.
"""
from __future__ import annotations

import argparse
import csv
import glob
import hashlib
import io
import json
import os
import re
import sys
from collections import namedtuple
from typing import Callable, Dict, List, Optional, Sequence, Tuple

from .aggregate import Aggregator
from .line import LineCounter
from .pipeline import CounterPipeline
from .tracker import Box, CentroidTracker

CACHE_VERSION = 1
DEFAULT_CACHE_FOLDER = ".validate-cache"

# Posições testadas na varredura: de 0,20 a 0,80, de 0,05 em 0,05.
SWEEP_POSITIONS = [round(0.20 + 0.05 * step, 2) for step in range(13)]
SWEEP_AXES = ("y", "x")
SWEEP_INSIDES = ("after", "before")

REQUIRED_COLUMNS = ("video", "boarded", "alighted")
UNPAIRED_WARNING = (
    "A line tuned on the same clips it is measured on is not an independent accuracy figure: the errors above are "
    "optimistic. Use --holdout, or film new clips, for a figure you can quote."
)

# Posição, eixo, lado de dentro e faixa: tudo o que define a linha de contagem.
LineSetting = namedtuple("LineSetting", "position axis inside margin")
# Uma linha do manifesto, já conferida.
Clip = namedtuple("Clip", "row video path condition setup manual_in manual_out overrides notes")
# O que o detector guardou de um vídeo.
Recording = namedtuple("Recording", "boxes fps width height model threshold")


class ManifestError(Exception):
    """Manifesto ou argumentos inválidos: o programa sai com código 2 sem processar nada."""


class _NullStore(object):
    """Para o CounterPipeline: aqui os eventos não importam, só os totais da linha."""

    def add(self, event: Dict[str, object]) -> None:
        pass


# ---------------------------------------------------------------- manifesto


def _text(row: Dict[str, Optional[str]], column: str) -> str:
    return (row.get(column) or "").strip()


def _count(text: str, column: str, where: str) -> int:
    if not re.match(r"^[0-9]+$", text):
        raise ManifestError("%s: '%s' must be a non-negative whole number, got '%s'." % (where, column, text))
    return int(text)


def _number(text: str, column: str, where: str) -> float:
    try:
        return float(text)
    except ValueError:
        raise ManifestError("%s: '%s' must be a number, got '%s'." % (where, column, text))


def read_manifest(path: str) -> List[Clip]:
    """Lê e confere o manifesto inteiro. Qualquer problema levanta ManifestError, com a linha."""
    try:
        with io.open(path, newline="", encoding="utf-8-sig") as handle:
            reader = csv.DictReader(handle)
            header = [name.strip() for name in (reader.fieldnames or [])]
            missing = [name for name in REQUIRED_COLUMNS if name not in header]
            if missing:
                raise ManifestError("Manifest %s is missing the column(s): %s." % (path, ", ".join(missing)))
            rows = []
            for line_number, raw in enumerate(reader, start=2):
                rows.append((line_number, {(key or "").strip(): value for key, value in raw.items()}))
    except (OSError, UnicodeDecodeError) as error:
        raise ManifestError("Could not read the manifest %s: %s" % (path, error))
    if not rows:
        raise ManifestError("Manifest %s has no rows." % path)

    folder = os.path.dirname(os.path.abspath(path))
    clips = []  # type: List[Clip]
    for line_number, row in rows:
        video = _text(row, "video")
        where = "Manifest row %d (%s)" % (line_number, video or "no video")
        if not video:
            raise ManifestError("%s: 'video' is empty." % where)
        full = os.path.join(folder, video)
        if not os.path.isfile(full):
            raise ManifestError("%s: video file not found: %s" % (where, full))
        manual_in = _count(_text(row, "boarded"), "boarded", where)
        manual_out = _count(_text(row, "alighted"), "alighted", where)
        overrides = {}  # type: Dict[str, object]
        if _text(row, "axis"):
            if _text(row, "axis") not in ("x", "y"):
                raise ManifestError("%s: 'axis' must be x or y." % where)
            overrides["axis"] = _text(row, "axis")
        if _text(row, "inside"):
            if _text(row, "inside") not in ("after", "before"):
                raise ManifestError("%s: 'inside' must be after or before." % where)
            overrides["inside"] = _text(row, "inside")
        if _text(row, "line"):
            value = _number(_text(row, "line"), "line", where)
            if not 0.0 < value < 1.0:
                raise ManifestError("%s: 'line' must be between 0 and 1." % where)
            overrides["position"] = value
        if _text(row, "margin"):
            value = _number(_text(row, "margin"), "margin", where)
            if value < 0:
                raise ManifestError("%s: 'margin' must not be negative." % where)
            overrides["margin"] = value
        clips.append(
            Clip(
                line_number,
                video,
                full,
                _text(row, "condition") or "geral",
                _text(row, "setup") or "padrao",
                manual_in,
                manual_out,
                overrides,
                _text(row, "notes"),
            )
        )
    return clips


# ---------------------------------------------------------------- cache das caixas


def _video_key(path: str) -> Tuple[str, int, int]:
    info = os.stat(path)
    return (os.path.abspath(path), info.st_size, info.st_mtime_ns)


def _cache_names(path: str, model: str, threshold: float) -> Tuple[str, str]:
    """Prefixo (só o vídeo) e nome completo do arquivo de cache: vídeo, tamanho, data, modelo e limiar."""
    key = _video_key(path)
    prefix = hashlib.sha1(("%s|%d|%d" % key).encode("utf-8")).hexdigest()[:20]
    full = hashlib.sha1(("%s|%s|%r" % (prefix, model, threshold)).encode("utf-8")).hexdigest()[:20]
    return prefix, "%s_%s.json" % (prefix, full)


def _parse_recording(data: object, path: str, model: Optional[str], threshold: float) -> Optional[Recording]:
    """Confere um cache lido do disco. None se não serve (outro vídeo, modelo, limiar, ou arquivo estragado)."""
    try:
        assert isinstance(data, dict)
        key = _video_key(path)
        if data["version"] != CACHE_VERSION or data["size"] != key[1] or data["mtime_ns"] != key[2]:
            return None
        if float(data["threshold"]) != float(threshold) or (model is not None and data["model"] != model):
            return None
        frames = [[(float(b[0]), float(b[1]), float(b[2]), float(b[3])) for b in frame] for frame in data["boxes"]]
        return Recording(frames, float(data["fps"]), int(data["width"]), int(data["height"]), str(data["model"]), float(data["threshold"]))
    except (AssertionError, KeyError, TypeError, ValueError, IndexError):
        return None


def load_cache(cache_dir: str, path: str, model: Optional[str], threshold: float) -> Optional[Recording]:
    """O cache válido do vídeo, ou None. Sem `model`, aceita o de qualquer modelo, se só houver um."""
    prefix, _ = _cache_names(path, model or "", threshold)
    found = []  # type: List[Recording]
    for candidate in sorted(glob.glob(os.path.join(cache_dir, prefix + "_*.json"))):
        try:
            with io.open(candidate, encoding="utf-8") as handle:
                recording = _parse_recording(json.load(handle), path, model, threshold)
        except (OSError, ValueError):
            continue
        if recording is not None:
            found.append(recording)
    if len({item.model for item in found}) > 1:
        raise ManifestError("%s has caches for several models: pass --model to choose one." % path)
    return found[0] if found else None


def save_cache(cache_dir: str, path: str, recording: Recording) -> None:
    """Grava só números: as caixas, os quadros por segundo, o tamanho da imagem, o modelo e o limiar."""
    key = _video_key(path)
    _, name = _cache_names(path, recording.model, recording.threshold)
    data = {
        "version": CACHE_VERSION,
        "video": os.path.basename(path),
        "size": key[1],
        "mtime_ns": key[2],
        "model": recording.model,
        "threshold": recording.threshold,
        "fps": recording.fps,
        "frame_count": len(recording.boxes),
        "width": recording.width,
        "height": recording.height,
        "boxes": [[list(box) for box in frame] for frame in recording.boxes],
    }
    os.makedirs(cache_dir, exist_ok=True)
    target = os.path.join(cache_dir, name)
    temporary = target + ".tmp"
    with io.open(temporary, "w", encoding="utf-8") as handle:
        json.dump(data, handle)
    os.replace(temporary, target)


def detect_video(path: str, detector, source_factory: Callable[[str], object], model: str, threshold: float) -> Recording:
    """Roda o detector em todos os quadros do vídeo (sem ritmo, sem pular) e guarda só as caixas."""
    source = source_factory(path)
    frames = []  # type: List[List[Box]]
    width = height = 0
    try:
        for frame in source.frames():  # type: ignore
            if not frames:
                shape = getattr(frame, "shape", None)
                if shape is not None and len(shape) >= 2:
                    height, width = int(shape[0]), int(shape[1])
            frames.append([tuple(box) for box in detector.detect(frame)])  # type: ignore
    finally:
        source.close()  # type: ignore
    if not frames:
        raise RuntimeError("The video has no frames: %s" % path)
    return Recording(frames, float(getattr(source, "fps", 30.0)), width, height, model, threshold)


# ---------------------------------------------------------------- contagem


def count_boxes(
    boxes: Sequence[Sequence[Box]], setting: LineSetting, max_distance: float, max_missed: int, stride: int = 1
) -> Tuple[int, int]:
    """Refaz a contagem com o CounterPipeline do contador. Devolve (embarques, desembarques)."""
    line = LineCounter(setting.position, setting.axis, setting.inside, setting.margin)
    # o relógio parado: a janela de eventos nunca fecha e os totais ficam todos na linha de contagem
    aggregator = Aggregator(clock=lambda: 0.0)
    pipeline = CounterPipeline(CentroidTracker(max_distance, max_missed), line, aggregator, _NullStore())  # type: ignore
    for index in range(0, len(boxes), stride):
        pipeline.process(boxes[index])
    pipeline.finish()
    return line.boarded, line.alighted


def sweep_settings(margin: float, axes: Sequence[str], insides: Sequence[str]) -> List[LineSetting]:
    """Todas as linhas da varredura que cabem na imagem com essa faixa."""
    settings = []
    for position in SWEEP_POSITIONS:
        if position - margin <= 0 or position + margin >= 1:
            continue
        for axis in axes:
            for inside in insides:
                settings.append(LineSetting(position, axis, inside, margin))
    return settings


def _tie_key(setting: LineSetting) -> Tuple[float, int, int, float]:
    return (round(abs(setting.position - 0.5), 6), 0 if setting.axis == "y" else 1, 0 if setting.inside == "after" else 1, setting.position)


def choose_setting(
    settings: Sequence[LineSetting], counts: Sequence[Dict[LineSetting, Tuple[int, int]]], manual: Sequence[Tuple[int, int]]
) -> Tuple[LineSetting, int]:
    """A linha com o menor erro absoluto somado nos vídeos. Empate: mais perto de 0,5, eixo y, depois dentro "after"."""
    best = None
    for setting in settings:
        error = sum(abs(count[setting][0] - hand[0]) + abs(count[setting][1] - hand[1]) for count, hand in zip(counts, manual))
        key = (error,) + _tie_key(setting)
        if best is None or key < best[0]:
            best = (key, setting, error)
    assert best is not None
    return best[1], best[2]


# ---------------------------------------------------------------- tabela


def _percent(automatic: int, manual: int) -> Optional[float]:
    return None if manual == 0 else abs(automatic - manual) * 100.0 / manual


def _row(name: str, items: Sequence[Dict[str, object]]) -> Dict[str, object]:
    manual_in = sum(int(item["manual_in"]) for item in items)  # type: ignore
    manual_out = sum(int(item["manual_out"]) for item in items)  # type: ignore
    auto_in = sum(int(item["auto_in"]) for item in items)  # type: ignore
    auto_out = sum(int(item["auto_out"]) for item in items)  # type: ignore
    return {
        "name": name,
        "clips": len(items),
        "manual_in": manual_in,
        "manual_out": manual_out,
        "auto_in": auto_in,
        "auto_out": auto_out,
        "error_in_percent": _percent(auto_in, manual_in),
        "error_out_percent": _percent(auto_out, manual_out),
        "diff_in": auto_in - manual_in,
        "diff_out": auto_out - manual_out,
        "net_drift": (auto_in - auto_out) - (manual_in - manual_out),
    }


def build_tables(results: Sequence[Dict[str, object]]) -> Dict[str, object]:
    """Uma linha por condição, o TOTAL e uma linha por vídeo. `results` traz os números de cada vídeo."""
    conditions = sorted({str(item["condition"]) for item in results})
    return {
        "conditions": [_row(name, [item for item in results if item["condition"] == name]) for name in conditions],
        "total": _row("TOTAL", results),
        "videos": [dict(_row("%s / %s" % (item["condition"], item["video"]), [item]), **{
            "fps": item["fps"], "frames": item["frames"], "resolution": item["resolution"], "duration_s": item["duration_s"], "line": item["line"]
        }) for item in results],
    }


COLUMNS = (
    ("name", "Condition"),
    ("clips", "Clips"),
    ("manual_in", "Manual in"),
    ("manual_out", "Manual out"),
    ("auto_in", "Auto in"),
    ("auto_out", "Auto out"),
    ("error_in_percent", "Error in"),
    ("error_out_percent", "Error out"),
    ("diff_in", "Diff in"),
    ("diff_out", "Diff out"),
    ("net_drift", "Net drift"),
)
VIDEO_COLUMNS = (("fps", "Frames/s"), ("frames", "Frames"), ("resolution", "Resolution"), ("duration_s", "Duration (s)"))


def _cell(key: str, value: object) -> str:
    if key.startswith("error_"):
        return "n/a" if value is None else "%.1f%%" % value  # type: ignore
    if key.startswith("diff_") or key == "net_drift":
        return "%+d" % value if value else "0"  # type: ignore
    if key == "fps":
        return "%.1f" % value  # type: ignore
    if key == "duration_s":
        return "%.1f" % value  # type: ignore
    return str(value)


def _grid(rows: Sequence[Dict[str, object]], first_title: str, extra: Sequence[Tuple[str, str]]) -> List[List[str]]:
    columns = [(COLUMNS[0][0], first_title)] + list(COLUMNS[1:]) + list(extra)
    grid = [[title for _, title in columns]]
    for row in rows:
        grid.append([_cell(key, row[key]) for key, _ in columns])
    return grid


def _text_table(grid: List[List[str]]) -> str:
    widths = [max(len(line[index]) for line in grid) for index in range(len(grid[0]))]
    lines = []
    for number, line in enumerate(grid):
        cells = [line[0].ljust(widths[0])] + [line[index].rjust(widths[index]) for index in range(1, len(line))]
        lines.append("  ".join(cells).rstrip())
        if number == 0:
            lines.append("  ".join("-" * width for width in widths))
    return "\n".join(lines)


def _markdown_table(grid: List[List[str]]) -> str:
    lines = ["| " + " | ".join(grid[0]) + " |", "|" + "|".join("---" if index == 0 else "---:" for index in range(len(grid[0]))) + "|"]
    for line in grid[1:]:
        lines.append("| " + " | ".join(line) + " |")
    return "\n".join(lines)


def _csv_text(grid: List[List[str]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    for line in grid:
        writer.writerow(line)
    return buffer.getvalue()


def render(report: Dict[str, object], fmt: str, per_video: bool) -> str:
    """O relatório no formato pedido: text, markdown, csv ou json."""
    tables = report["tables"]  # type: Dict[str, object]
    summary_rows = list(tables["conditions"]) + [tables["total"]]  # type: ignore
    settings = report["settings"]  # type: List[str]
    notes = report["notes"]  # type: List[str]
    warnings = report["warnings"]  # type: List[str]
    video_rows = tables["videos"]  # type: List[Dict[str, object]]  # type: ignore

    if fmt == "json":
        data = dict(report)
        data["tables"] = {"conditions": tables["conditions"], "total": tables["total"]}
        if per_video:
            data["tables"]["videos"] = video_rows  # type: ignore
        return json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n"

    main = _grid(summary_rows, "Condition", ())
    videos = _grid(video_rows, "Clip", VIDEO_COLUMNS) if per_video else None
    if fmt == "csv":
        text = _csv_text(main)
        if videos is not None:
            text += "\n" + _csv_text(videos)
        return text

    if fmt == "markdown":
        parts = ["\n".join("- " + line for line in settings), "", _markdown_table(main)]
        if videos is not None:
            parts += ["", "Per clip:", "", _markdown_table(videos)]
        if notes:
            parts += [""] + ["- " + line for line in notes]
        for warning in warnings:
            parts += ["", "**Warning:** " + warning]
        return "\n".join(parts) + "\n"

    parts = list(settings) + ["", _text_table(main)]
    if videos is not None:
        parts += ["", "Per clip:", "", _text_table(videos)]
    if notes:
        parts += [""] + list(notes)
    for warning in warnings:
        parts += ["", "WARNING: " + warning]
    return "\n".join(parts) + "\n"


# ---------------------------------------------------------------- linha de comando


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="counter.validate",
        description="Measures the error of the automatic count against hand counts of recorded videos. The detector "
        "runs once per video and only numbers are kept; the counting line can be changed afterwards.",
    )
    parser.add_argument("--manifest", required=True, help="CSV with the columns video, boarded, alighted (and optionally condition, setup, axis, line, inside, margin, notes)")
    parser.add_argument("--model", help="TensorFlow Lite detection model (needed only for clips without a valid cache)")
    parser.add_argument("--threshold", type=float, default=0.5, help="minimum detection score, 0 to 1 (default: 0.5)")
    parser.add_argument("--edgetpu", choices=("auto", "on", "off"), default="auto", help="use the Edge TPU accelerator (default: auto, by model file name)")

    parser.add_argument("--line", type=float, default=0.5, help="position of the counting line, 0 to 1 (default: 0.5)")
    parser.add_argument("--axis", choices=("x", "y"), help="y: horizontal line; x: vertical line (default: y; with --sweep, tries both)")
    parser.add_argument("--inside", choices=("after", "before"), help="side of the bus interior (default: after; with --sweep, tries both)")
    parser.add_argument("--margin", type=float, default=0.05, help="half width of the band around the line (default: 0.05)")
    parser.add_argument("--max-distance", type=float, default=0.2, help="how far a person may move between two frames, 0 to 1 (default: 0.2)")
    parser.add_argument("--max-missed", type=int, default=8, help="frames a person may go undetected before being forgotten (default: 8)")

    parser.add_argument("--sweep", action="store_true", help="try the line from 0.20 to 0.80 on both axes and sides, and pick the best per setup")
    parser.add_argument("--holdout", action="store_true", help="cross-validation: tune the line on the other clips of the setup and count each clip with it (implies --sweep)")
    parser.add_argument("--stride", type=int, default=1, help="replay only every Nth frame, to see what a lower frame rate does (default: 1)")
    parser.add_argument("--cache", help="folder of the saved detections (default: .validate-cache beside the manifest)")
    parser.add_argument("--format", choices=("text", "markdown", "csv", "json"), default="text", help="output format (default: text)")
    parser.add_argument("--output", help="also write the report to this file")
    parser.add_argument("--per-video", action="store_true", help="add one row per clip, with frames per second, frames, resolution and duration")
    args = parser.parse_args(argv)

    if args.holdout:
        args.sweep = True
    if args.stride < 1:
        parser.error("--stride must be 1 or more")
    if not 0.0 <= args.threshold <= 1.0:
        parser.error("--threshold must be between 0 and 1")
    if args.max_missed < 0:
        parser.error("--max-missed must not be negative")
    return args


def _default_detector(model: str, threshold: float, edgetpu: str):
    from .detector import PersonDetector  # só aqui, para a ferramenta rodar do cache sem TensorFlow Lite

    return PersonDetector(model, threshold, edgetpu)


def _default_source(path: str):
    from .sources import VideoSource  # só aqui, para a ferramenta rodar do cache sem OpenCV

    return VideoSource(path, fast=True)


def _setting_for(clip: Clip, args: argparse.Namespace) -> LineSetting:
    """A linha de um vídeo fora da varredura: a da linha de comando, com o que o manifesto trocar."""
    values = {"position": args.line, "axis": args.axis or "y", "inside": args.inside or "after", "margin": args.margin}
    values.update(clip.overrides)
    return LineSetting(values["position"], values["axis"], values["inside"], values["margin"])  # type: ignore


def _describe(setting: LineSetting) -> str:
    return "%s=%.2f inside=%s margin=%.2f" % (setting.axis, setting.position, setting.inside, setting.margin)


def run(
    args: argparse.Namespace,
    detector_factory: Callable[[str, float, str], object] = _default_detector,
    source_factory: Callable[[str], object] = _default_source,
) -> Tuple[int, Optional[Dict[str, object]]]:
    """Devolve (código de saída, relatório). Os dois parâmetros finais existem para os testes injetarem um detector falso."""
    clips = read_manifest(args.manifest)
    if args.sweep and any(clip.overrides for clip in clips):
        raise ManifestError("The manifest sets axis, line, inside or margin on some rows; that cannot be combined with --sweep or --holdout.")
    # confere as linhas antes de qualquer trabalho
    for clip in clips:
        setting = _setting_for(clip, args)
        try:
            LineCounter(setting.position, setting.axis, setting.inside, setting.margin)
        except ValueError as error:
            raise ManifestError("Manifest row %d (%s): %s." % (clip.row, clip.video, error))
    axes = (args.axis,) if args.axis else SWEEP_AXES
    insides = (args.inside,) if args.inside else SWEEP_INSIDES
    candidates = sweep_settings(args.margin, axes, insides) if args.sweep else []
    if args.sweep and not candidates:
        raise ManifestError("--margin %s leaves no room for any line position between 0.20 and 0.80." % args.margin)

    if args.output:
        folder = os.path.dirname(os.path.abspath(args.output))
        if not os.path.isdir(folder):
            raise ManifestError("Could not write %s: the folder does not exist." % args.output)
    cache_dir = args.cache or os.path.join(os.path.dirname(os.path.abspath(args.manifest)), DEFAULT_CACHE_FOLDER)
    model_name = os.path.basename(args.model) if args.model else None
    # o mesmo arquivo pode aparecer em várias linhas: a detecção é por arquivo, não por linha
    by_path = {}  # type: Dict[str, Recording]
    missing = []  # type: List[Clip]
    for clip in clips:
        if clip.path in by_path or any(other.path == clip.path for other in missing):
            continue
        recording = load_cache(cache_dir, clip.path, model_name, args.threshold)
        if recording is None:
            missing.append(clip)
        else:
            by_path[clip.path] = recording
    if missing and not args.model:
        raise ManifestError(
            "--model is required: no valid saved detections for %s." % ", ".join("row %d (%s)" % (clip.row, clip.video) for clip in missing)
        )
    if missing and not os.path.isfile(args.model):
        raise ManifestError("Model file not found: %s" % args.model)
    if missing:
        try:
            detector = detector_factory(args.model, args.threshold, args.edgetpu)
        except (ImportError, OSError, ValueError) as error:
            raise ManifestError("Could not load the model %s: %s" % (args.model, error))
        for number, clip in enumerate(missing, start=1):
            print("Detecting %d of %d: %s" % (number, len(missing), clip.video), file=sys.stderr)
            try:
                recording = detect_video(clip.path, detector, source_factory, model_name or "", args.threshold)
            except (RuntimeError, ImportError, OSError, ValueError) as error:
                raise ManifestError("Manifest row %d (%s): %s" % (clip.row, clip.video, error))
            save_cache(cache_dir, clip.path, recording)
            by_path[clip.path] = recording
    recordings = {clip.row: by_path[clip.path] for clip in clips}  # type: Dict[int, Recording]

    def count(clip: Clip, setting: LineSetting) -> Tuple[int, int]:
        return count_boxes(recordings[clip.row].boxes, setting, args.max_distance, args.max_missed, args.stride)

    notes = []  # type: List[str]
    warnings = []  # type: List[str]
    settings_lines = []  # type: List[str]
    used = {}  # type: Dict[int, LineSetting]
    counted = []  # type: List[Clip]

    if not args.sweep:
        settings_lines.append("Counting line: " + _describe(_setting_for(clips[0], args)) + (" (some rows set their own line)" if any(c.overrides for c in clips) else ""))
        for clip in clips:
            used[clip.row] = _setting_for(clip, args)
        counted = list(clips)
    else:
        # contagem de cada vídeo em cada linha candidata, uma vez só
        grid = {clip.row: {setting: count(clip, setting) for setting in candidates} for clip in clips}
        setups = {}  # type: Dict[str, List[Clip]]
        for clip in clips:
            setups.setdefault(clip.setup, []).append(clip)
        settings_lines.append("Sweep: line %.2f to %.2f, axes %s, inside %s (margin %.2f)" % (SWEEP_POSITIONS[0], SWEEP_POSITIONS[-1], "/".join(axes), "/".join(insides), args.margin))

        def tune(group: Sequence[Clip]) -> Tuple[LineSetting, int]:
            return choose_setting(candidates, [grid[c.row] for c in group], [(c.manual_in, c.manual_out) for c in group])

        if args.holdout:
            settings_lines.append("Cross-validation: each clip is counted with the line tuned on the other clips of its setup.")
            for name in sorted(setups):
                group = setups[name]
                if len(group) < 2:
                    notes.append("Setup '%s' has a single clip (%s): no cross-validation possible, left out of the held-out total." % (name, group[0].video))
                    continue
                for clip in group:
                    others = [other for other in group if other is not clip]
                    used[clip.row], _ = tune(others)
                    counted.append(clip)
                    settings_lines.append("  %s / %s: %s" % (name, clip.video, _describe(used[clip.row])))
            if not counted:
                raise ManifestError("--holdout needs at least one setup with two or more clips.")
        else:
            for name in sorted(setups):
                group = setups[name]
                chosen, error = tune(group)
                settings_lines.append("Setup '%s': %s (total absolute error %d over %d clip%s)" % (name, _describe(chosen), error, len(group), "" if len(group) == 1 else "s"))
                for clip in group:
                    used[clip.row] = chosen
            counted = list(clips)
            warnings.append(UNPAIRED_WARNING)

    if args.stride > 1:
        settings_lines.append("Replaying every %d%s frame: a 30 frames/s clip is counted at about %.1f frames/s." % (args.stride, _ordinal(args.stride), 30.0 / args.stride))
    settings_lines.append("Tracker: max-distance %s, max-missed %d. Detection threshold %s." % (args.max_distance, args.max_missed, args.threshold))

    results = []  # type: List[Dict[str, object]]
    for clip in counted:
        recording = recordings[clip.row]
        auto_in, auto_out = count(clip, used[clip.row])
        results.append(
            {
                "condition": clip.condition,
                "setup": clip.setup,
                "video": clip.video,
                "manual_in": clip.manual_in,
                "manual_out": clip.manual_out,
                "auto_in": auto_in,
                "auto_out": auto_out,
                "fps": recording.fps,
                "frames": len(recording.boxes),
                "resolution": "%dx%d" % (recording.width, recording.height),
                "duration_s": len(recording.boxes) / recording.fps,
                "line": _describe(used[clip.row]),
            }
        )
    report = {
        "settings": settings_lines,
        "notes": notes,
        "warnings": warnings,
        "tables": build_tables(results),
    }  # type: Dict[str, object]
    return 0, report


def _ordinal(number: int) -> str:
    if 10 <= number % 100 <= 20:
        return "th"
    return {1: "st", 2: "nd", 3: "rd"}.get(number % 10, "th")


def main(
    argv: Optional[Sequence[str]] = None,
    detector_factory: Callable[[str, float, str], object] = _default_detector,
    source_factory: Callable[[str], object] = _default_source,
) -> int:
    args = parse_args(argv)
    try:
        code, report = run(args, detector_factory, source_factory)
    except ManifestError as error:
        print("error: %s" % error, file=sys.stderr)
        return 2
    assert report is not None
    text = render(report, args.format, args.per_video)
    if args.format == "csv":
        # o CSV fica só com a tabela; o resto vai para o erro padrão
        for line in list(report["settings"]) + list(report["notes"]) + ["WARNING: " + w for w in report["warnings"]]:  # type: ignore
            print(line, file=sys.stderr)
    sys.stdout.write(text)
    if args.output:
        try:
            with io.open(args.output, "w", encoding="utf-8", newline="") as handle:
                handle.write(text)
        except OSError:
            print("error: could not write %s" % args.output, file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
