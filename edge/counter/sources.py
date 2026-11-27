"""De onde vêm os quadros: a câmera, um vídeo gravado ou pessoas inventadas (para testar sem câmera nem modelo)."""
from __future__ import annotations

import random
import time
from typing import Iterator, List, Optional

from .tracker import Box


class VideoSource(object):
    """Quadros de uma câmera (número ou /dev/video*) ou de um arquivo de vídeo.

    O arquivo é lido no ritmo em que foi gravado, para o painel se comportar como se fosse ao vivo. Se a detecção
    for mais lenta que o vídeo, quadros são pulados para não acumular atraso. Com `fast`, lê o mais rápido que der.
    """

    def __init__(self, source: str, fast: bool = False, loop: bool = False) -> None:
        import cv2  # só aqui, para o resto do contador rodar sem OpenCV

        self.is_camera = source.isdigit() or source.startswith("/dev/")
        self.fast = fast
        self.loop = loop
        self._capture = cv2.VideoCapture(int(source) if source.isdigit() else source)
        if not self._capture.isOpened():
            raise RuntimeError("Could not open the video source: %s" % source)
        fps = self._capture.get(cv2.CAP_PROP_FPS)
        self.fps = float(fps) if fps and fps > 0 else 30.0
        self._rewind = cv2.CAP_PROP_POS_FRAMES

    def frames(self) -> Iterator[object]:
        started = time.monotonic()
        index = 0
        while True:
            ok, frame = self._capture.read()
            if not ok:
                if self.is_camera:
                    raise RuntimeError("The camera stopped sending frames.")
                if self.loop:
                    self._capture.set(self._rewind, 0)
                    continue
                return
            index += 1
            yield frame
            if self.is_camera or self.fast:
                continue
            delay = started + index / self.fps - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            else:
                for _ in range(int(-delay * self.fps)):
                    if not self._capture.grab():
                        break
                    index += 1

    def close(self) -> None:
        self._capture.release()


class _Walker(object):
    def __init__(self, across: float, boarding: bool) -> None:
        self.across = across
        self.boarding = boarding
        self.progress = 0.0


class SyntheticSource(object):
    """Pessoas inventadas que cruzam a linha, uma de cada vez ou em pequenos grupos.

    Serve para testar a cadeia inteira (contagem, fila, envio, painel) em qualquer computador. Com a mesma semente,
    as pessoas são sempre as mesmas, então os totais se repetem.
    """

    def __init__(
        self,
        axis: str = "y",
        inside: str = "after",
        fps: float = 10.0,
        every_seconds: float = 2.0,
        crossing_seconds: float = 1.5,
        boarding_share: float = 0.6,
        people: Optional[int] = None,
        seed: int = 1,
        fast: bool = False,
    ) -> None:
        self.axis = axis
        self.inside = inside
        self.fps = fps
        self.every_frames = max(1, int(round(every_seconds * fps)))
        self.step = 1.0 / max(1.0, crossing_seconds * fps)
        self.boarding_share = boarding_share
        self.people = people
        self.fast = fast
        self._random = random.Random(seed)
        # quantos embarques e desembarques a fonte já terminou de encenar: os testes comparam com o que foi contado
        self.boarded = 0
        self.alighted = 0

    def _box(self, walker: _Walker) -> Box:
        # anda de 0.1 a 0.9 no eixo da linha; "boarding" termina do lado de dentro
        towards_after = walker.boarding == (self.inside == "after")
        along = 0.1 + 0.8 * walker.progress if towards_after else 0.9 - 0.8 * walker.progress
        x, y = (walker.across, along) if self.axis == "y" else (along, walker.across)
        return (max(0.0, x - 0.06), max(0.0, y - 0.09), min(1.0, x + 0.06), min(1.0, y + 0.09))

    def frames(self) -> Iterator[List[Box]]:
        walkers = []  # type: List[_Walker]
        started = 0
        frame = 0
        while True:
            if frame % self.every_frames == 0 and (self.people is None or started < self.people):
                # no máximo duas pessoas ao mesmo tempo, em faixas separadas, para o rastreador não confundir
                lane = 0.3 if started % 2 == 0 else 0.7
                walkers.append(_Walker(lane + self._random.uniform(-0.05, 0.05), self._random.random() < self.boarding_share))
                started += 1
            for walker in walkers:
                walker.progress += self.step
            for walker in [w for w in walkers if w.progress >= 1.0]:
                walkers.remove(walker)
                if walker.boarding:
                    self.boarded += 1
                else:
                    self.alighted += 1
            yield [self._box(walker) for walker in walkers]
            frame += 1
            if self.people is not None and started >= self.people and not walkers:
                return
            if not self.fast:
                time.sleep(1.0 / self.fps)

    def close(self) -> None:
        pass
