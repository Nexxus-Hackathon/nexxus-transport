"""Fila sem internet: os eventos ficam gravados em disco até a API confirmar que recebeu."""
from __future__ import annotations

import sqlite3
import time
from typing import Dict, Iterable, List

PENDING = 0
SENT = 1
# a API recusou o evento como inválido: não adianta reenviar
REJECTED = 2


class EventStore(object):
    """Eventos de contagem em um arquivo SQLite.

    Cada evento é gravado antes de qualquer tentativa de envio. Se a internet cair ou o aparelho desligar, nada se
    perde: o que ficou pendente sai quando a conexão voltar. Os eventos enviados continuam no arquivo, como registro
    do que o contador contou.

    Cada linha de execução abre a sua conexão (crie um EventStore por thread, com o mesmo caminho).
    """

    def __init__(self, path: str) -> None:
        self.path = path
        self._db = sqlite3.connect(path, timeout=10)
        # WAL: quem envia lê enquanto quem conta grava, sem um travar o outro
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS events ("
            " id TEXT PRIMARY KEY,"
            " at TEXT NOT NULL,"
            " boarded INTEGER NOT NULL,"
            " alighted INTEGER NOT NULL,"
            " state INTEGER NOT NULL DEFAULT 0,"
            " created REAL NOT NULL)"
        )
        self._db.commit()

    def add(self, event: Dict[str, object]) -> None:
        self._db.execute(
            "INSERT OR IGNORE INTO events (id, at, boarded, alighted, state, created) VALUES (?, ?, ?, ?, ?, ?)",
            (event["id"], event["at"], event["boarded"], event["alighted"], PENDING, time.time()),
        )
        self._db.commit()

    def pending(self, limit: int = 200) -> List[Dict[str, object]]:
        """Os eventos ainda não confirmados, do mais antigo para o mais novo."""
        rows = self._db.execute(
            "SELECT id, at, boarded, alighted FROM events WHERE state = ? ORDER BY at, id LIMIT ?", (PENDING, limit)
        ).fetchall()
        return [{"id": row[0], "at": row[1], "boarded": row[2], "alighted": row[3]} for row in rows]

    def mark(self, ids: Iterable[str], state: int) -> None:
        self._db.executemany("UPDATE events SET state = ? WHERE id = ?", [(state, event_id) for event_id in ids])
        self._db.commit()

    def count(self, state: int) -> int:
        return self._db.execute("SELECT COUNT(*) FROM events WHERE state = ?", (state,)).fetchone()[0]

    def totals(self) -> Dict[str, int]:
        """Total de embarques e desembarques já contados, enviados ou não."""
        row = self._db.execute("SELECT COALESCE(SUM(boarded), 0), COALESCE(SUM(alighted), 0) FROM events").fetchone()
        return {"boarded": row[0], "alighted": row[1]}

    def close(self) -> None:
        self._db.close()
