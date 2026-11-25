"""O caminho de um quadro: pessoas detectadas, rastreador, linha de contagem, evento e fila em disco."""
from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

from .aggregate import Aggregator
from .line import LineCounter
from .store import EventStore
from .tracker import Box, CentroidTracker, Track


class CounterPipeline(object):
    """Recebe as caixas das pessoas de cada quadro e grava na fila os eventos de contagem que fecharem.

    Não sabe de câmera nem de modelo: quem chama entrega as caixas. Por isso dá para testar a contagem inteira com
    trajetórias inventadas, sem hardware.
    """

    def __init__(self, tracker: CentroidTracker, line: LineCounter, aggregator: Aggregator, store: EventStore) -> None:
        self.tracker = tracker
        self.line = line
        self.aggregator = aggregator
        self.store = store
        self.frames = 0

    def process(self, boxes: Sequence[Box]) -> Tuple[List[Track], Optional[Dict[str, object]]]:
        """Processa um quadro. Devolve as pessoas vistas nele e o evento gravado, se algum fechou."""
        self.frames += 1
        tracks = self.tracker.update(boxes)
        boarded, alighted = self.line.update(tracks)
        if boarded or alighted:
            self.aggregator.add(boarded, alighted)
        if self.frames % 100 == 0:
            self.line.forget_missing(self.tracker.ids())
        return tracks, self._emit(force=False)

    def finish(self) -> Optional[Dict[str, object]]:
        """Fecha o que estiver acumulado. Chamado ao desligar, para não perder as últimas travessias."""
        return self._emit(force=True)

    def _emit(self, force: bool) -> Optional[Dict[str, object]]:
        event = self.aggregator.poll(force=force)
        if event is not None:
            self.store.add(event)
        return event
