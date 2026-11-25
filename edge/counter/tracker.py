"""Rastreador: liga as pessoas detectadas num quadro às do quadro anterior, pela distância entre os centros."""
from __future__ import annotations

from typing import Dict, List, Sequence, Tuple

# Caixa de uma pessoa na imagem: (x1, y1, x2, y2), de 0 a 1, com a origem no canto de cima à esquerda.
Box = Tuple[float, float, float, float]
Point = Tuple[float, float]


def center(box: Box) -> Point:
    x1, y1, x2, y2 = box
    return ((x1 + x2) / 2.0, (y1 + y2) / 2.0)


class Track(object):
    """Uma pessoa acompanhada ao longo dos quadros."""

    def __init__(self, track_id: int, position: Point) -> None:
        self.id = track_id
        self.position = position
        # quadros seguidos em que a pessoa não foi detectada
        self.missed = 0


class CentroidTracker(object):
    """Associa cada detecção à pessoa mais próxima do quadro anterior.

    `max_distance` é o quanto alguém pode andar entre dois quadros (na escala de 0 a 1 da imagem) e ainda ser a mesma
    pessoa. `max_missed` é por quantos quadros uma pessoa some antes de ser esquecida: o detector falha de vez em
    quando, e esquecer cedo demais faria a mesma pessoa virar duas.

    Quem ficou sem ser detectado continuou andando: a cada quadro perdido, a distância aceita cresce, até o triplo.
    """

    # até quantas vezes `max_distance` a busca se alarga para quem ficou alguns quadros sem ser detectado
    MAX_REACH = 3

    def __init__(self, max_distance: float = 0.2, max_missed: int = 8) -> None:
        self.max_distance = max_distance
        self.max_missed = max_missed
        self._tracks = {}  # type: Dict[int, Track]
        self._next_id = 1

    def update(self, boxes: Sequence[Box]) -> List[Track]:
        """Recebe as caixas do quadro e devolve as pessoas vistas nele, cada uma com a posição nova."""
        points = [center(box) for box in boxes]
        pairs = []  # type: List[Tuple[float, int, int]]
        for track in self._tracks.values():
            reach = self.max_distance * min(1 + track.missed, self.MAX_REACH)
            for index, point in enumerate(points):
                distance = ((track.position[0] - point[0]) ** 2 + (track.position[1] - point[1]) ** 2) ** 0.5
                if distance <= reach:
                    pairs.append((distance, track.id, index))

        # os pares mais próximos primeiro; cada pessoa e cada detecção entram em um par só
        pairs.sort()
        matched_tracks = set()
        matched_points = set()
        seen = []  # type: List[Track]
        for _, track_id, index in pairs:
            if track_id in matched_tracks or index in matched_points:
                continue
            matched_tracks.add(track_id)
            matched_points.add(index)
            track = self._tracks[track_id]
            track.position = points[index]
            track.missed = 0
            seen.append(track)

        for track_id in list(self._tracks):
            if track_id in matched_tracks:
                continue
            track = self._tracks[track_id]
            track.missed += 1
            if track.missed > self.max_missed:
                del self._tracks[track_id]

        for index, point in enumerate(points):
            if index in matched_points:
                continue
            track = Track(self._next_id, point)
            self._next_id += 1
            self._tracks[track.id] = track
            seen.append(track)

        seen.sort(key=lambda t: t.id)
        return seen

    def ids(self) -> List[int]:
        """As pessoas ainda acompanhadas, inclusive as que sumiram há poucos quadros."""
        return list(self._tracks)
