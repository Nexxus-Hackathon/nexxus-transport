"""Envio para a API: manda o que está na fila e, se não der, tenta de novo mais tarde."""
from __future__ import annotations

import json
import logging
import threading
import urllib.error
import urllib.request
from typing import Dict, List, Optional

from .store import REJECTED, SENT, EventStore

log = logging.getLogger("counter.uploader")

# resultado de uma tentativa de envio
OK = "ok"
RETRY = "retry"
INVALID = "invalid"

# o máximo de eventos que a API aceita num lote (LIMITS.eventsPerBatch em packages/contract/src/validate.ts)
MAX_BATCH = 500


class Uploader(object):
    """Envia os eventos pendentes para POST <api>/counts, em lotes.

    A API ignora evento repetido, então reenviar é sempre seguro: se a resposta se perder no caminho, o lote sai de
    novo na próxima vez e nada é contado duas vezes.
    """

    def __init__(self, api_url: str, vehicle_id: str, token: str = "", timeout: float = 5.0, batch_size: int = 200) -> None:
        self.url = api_url.rstrip("/") + "/counts"
        self.vehicle_id = vehicle_id
        self.token = token
        self.timeout = timeout
        self.batch_size = max(1, min(batch_size, MAX_BATCH))

    def post(self, events: List[Dict[str, object]]) -> str:
        """Envia um lote. Devolve OK, RETRY (tentar mais tarde) ou INVALID (a API recusou o conteúdo)."""
        body = json.dumps({"vehicleId": self.vehicle_id, "events": events}).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        request = urllib.request.Request(self.url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                response.read()
            return OK
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", "replace")[:200]
            if error.code == 400:
                log.error("API refused the batch as invalid (400): %s", detail)
                return INVALID
            if error.code in (401, 403):
                log.error("API refused the counter token (%s). Check --token and COUNTER_TOKEN.", error.code)
            elif error.code == 404:
                # erro de configuração, não de conteúdo: as contagens ficam na fila até alguém corrigir
                log.error(
                    "Not found (404): %s with vehicle %s. Check --api (it usually ends in /api) and --vehicle. "
                    "Events stay in the queue.",
                    self.url,
                    self.vehicle_id,
                )
            else:
                log.warning("API answered %s: %s", error.code, detail)
            return RETRY
        except (urllib.error.URLError, OSError) as error:
            log.info("API unreachable (%s). Events stay in the queue.", error)
            return RETRY

    def flush(self, store: EventStore) -> str:
        """Esvazia a fila enquanto os envios derem certo. Devolve o resultado do último lote."""
        result = OK
        while True:
            events = store.pending(self.batch_size)
            if not events:
                return result
            ids = [str(event["id"]) for event in events]
            result = self.post(events)
            if result == OK:
                store.mark(ids, SENT)
            elif result == INVALID:
                if len(events) == 1:
                    store.mark(ids, REJECTED)
                else:
                    # um evento ruim não pode segurar os outros: manda um por um e separa o que a API recusar
                    for event in events:
                        single = self.post([event])
                        if single == OK:
                            store.mark([str(event["id"])], SENT)
                        elif single == INVALID:
                            store.mark([str(event["id"])], REJECTED)
                        else:
                            return single
                result = OK
            else:
                return result


class UploadLoop(threading.Thread):
    """Linha de execução que envia a fila de tempos em tempos, sem parar a contagem enquanto espera a rede.

    Depois de uma falha, a espera dobra a cada tentativa, até `max_wait` segundos.
    """

    def __init__(self, uploader: Uploader, store_path: str, interval: float = 2.0, max_wait: float = 60.0) -> None:
        super(UploadLoop, self).__init__(name="upload-loop", daemon=True)
        self.uploader = uploader
        self.store_path = store_path
        self.interval = interval
        self.max_wait = max_wait
        self._stop_event = threading.Event()
        self.last_result = None  # type: Optional[str]

    def run(self) -> None:
        store = EventStore(self.store_path)
        wait = self.interval
        try:
            while not self._stop_event.is_set():
                self.last_result = self.uploader.flush(store)
                wait = self.interval if self.last_result == OK else min(self.max_wait, wait * 2)
                self._stop_event.wait(wait)
            # ao desligar, uma última tentativa de mandar o que sobrou
            self.last_result = self.uploader.flush(store)
        finally:
            store.close()

    def stop(self) -> None:
        self._stop_event.set()
