"""Linha de contagem: quem cruza para dentro é embarque, quem cruza para fora é desembarque."""
from __future__ import annotations

from typing import Dict, Iterable, Tuple

from .tracker import Track

OUTSIDE = "outside"
INSIDE = "inside"


class LineCounter(object):
    """Conta as pessoas que cruzam uma linha reta na imagem.

    A linha fica em `position` (de 0 a 1) no eixo `axis`: "y" para uma linha horizontal, que as pessoas cruzam
    andando para cima ou para baixo na imagem, e "x" para uma linha vertical. `inside` diz de que lado fica o
    interior do ônibus: "after" é o lado de coordenada maior (abaixo ou à direita), "before" é o outro.

    Em volta da linha há uma faixa de `margin` para cada lado. Só conta quem sai de um lado da faixa e chega ao
    outro: quem para em cima da linha, ou balança perto dela, não é contado várias vezes.
    """

    def __init__(self, position: float = 0.5, axis: str = "y", inside: str = "after", margin: float = 0.05) -> None:
        if axis not in ("x", "y"):
            raise ValueError('axis must be "x" or "y"')
        if inside not in ("after", "before"):
            raise ValueError('inside must be "after" or "before"')
        if not 0.0 < position < 1.0:
            raise ValueError("position must be between 0 and 1")
        if margin < 0 or position - margin <= 0 or position + margin >= 1:
            raise ValueError("margin must keep the band inside the image")
        self.position = position
        self.axis = axis
        self.inside = inside
        self.margin = margin
        self.boarded = 0
        self.alighted = 0
        # o último lado da faixa em que cada pessoa esteve
        self._sides = {}  # type: Dict[int, str]

    def side_of(self, point: Tuple[float, float]) -> str:
        """De que lado da faixa o ponto está: INSIDE, OUTSIDE ou "" (dentro da faixa)."""
        value = point[1] if self.axis == "y" else point[0]
        if value > self.position + self.margin:
            return INSIDE if self.inside == "after" else OUTSIDE
        if value < self.position - self.margin:
            return OUTSIDE if self.inside == "after" else INSIDE
        return ""

    def update(self, tracks: Iterable[Track]) -> Tuple[int, int]:
        """Recebe as pessoas vistas no quadro e devolve (embarques, desembarques) deste quadro."""
        boarded = 0
        alighted = 0
        seen = set()
        for track in tracks:
            seen.add(track.id)
            side = self.side_of(track.position)
            if not side:
                continue
            previous = self._sides.get(track.id)
            if previous and previous != side:
                if side == INSIDE:
                    boarded += 1
                else:
                    alighted += 1
            self._sides[track.id] = side

        self.boarded += boarded
        self.alighted += alighted
        return boarded, alighted

    def forget_missing(self, active_ids: Iterable[int]) -> None:
        """Esquece o lado de quem o rastreador já esqueceu, para a memória não crescer sem fim."""
        keep = set(active_ids)
        for track_id in list(self._sides):
            if track_id not in keep:
                del self._sides[track_id]
