"""Junta as travessias em eventos de contagem, no formato que a API recebe em POST /counts."""
from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from typing import Callable, Dict, Optional


def iso_utc(timestamp: float) -> str:
    """Data e hora em ISO 8601 (UTC), com milissegundos: 2026-12-03T21:00:00.000Z."""
    moment = datetime.fromtimestamp(timestamp, tz=timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (moment.microsecond // 1000)


class Aggregator(object):
    """Acumula embarques e desembarques e fecha um evento a cada `window_seconds`.

    Sem movimento, não fecha evento, a não ser a cada `heartbeat_seconds`: um evento de zero pessoas que serve de
    sinal de vida, para a API saber que o contador continua ligado.
    """

    def __init__(
        self,
        window_seconds: float = 5.0,
        heartbeat_seconds: float = 120.0,
        clock: Callable[[], float] = time.time,
        new_id: Callable[[], str] = lambda: uuid.uuid4().hex,
    ) -> None:
        self.window_seconds = window_seconds
        self.heartbeat_seconds = heartbeat_seconds
        self._clock = clock
        self._new_id = new_id
        self._boarded = 0
        self._alighted = 0
        now = clock()
        self._window_started = now
        self._last_event = now

    def add(self, boarded: int, alighted: int) -> None:
        self._boarded += boarded
        self._alighted += alighted

    def poll(self, force: bool = False) -> Optional[Dict[str, object]]:
        """Devolve o evento da janela que fechou, ou None. Com `force`, fecha o que houver (ao desligar)."""
        now = self._clock()
        moved = self._boarded > 0 or self._alighted > 0
        window_closed = now - self._window_started >= self.window_seconds
        heartbeat_due = now - self._last_event >= self.heartbeat_seconds

        if moved and (window_closed or force):
            return self._close(now)
        if not moved and heartbeat_due:
            return self._close(now)
        if not moved and window_closed:
            # janela vazia: recomeça, para a próxima travessia não fechar um evento na mesma hora
            self._window_started = now
        return None

    def _close(self, now: float) -> Dict[str, object]:
        event = {"id": self._new_id(), "at": iso_utc(now), "boarded": self._boarded, "alighted": self._alighted}
        self._boarded = 0
        self._alighted = 0
        self._window_started = now
        self._last_event = now
        return event
