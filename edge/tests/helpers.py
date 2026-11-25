"""Apoio dos testes: uma API de mentira, que roda neste computador e anota o que recebeu."""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Dict, List, Optional


class FakeApi(object):
    """Responde POST /counts como a API de verdade responderia, sem rede de fora.

    `status` troca a resposta (por exemplo 500). Um evento com `boarded` negativo recebe 400, como na API. Com
    `expected_token`, exige o cabeçalho Authorization. `unknown_vehicle` faz a API responder 404 para o ônibus.
    `lose_answer` imita a resposta que se perde no caminho: a API grava o lote, mas o contador recebe um erro.
    """

    def __init__(self, expected_token: str = "") -> None:
        self.batches = []  # type: List[Dict[str, object]]
        self.headers = []  # type: List[Dict[str, str]]
        self.status = 200
        self.expected_token = expected_token
        self.unknown_vehicle = False
        self.lose_answer = False
        self._server = None  # type: Optional[HTTPServer]
        self._thread = None  # type: Optional[threading.Thread]
        self.port = 0

    @property
    def url(self) -> str:
        return "http://127.0.0.1:%d" % self.port

    def events(self) -> List[Dict[str, object]]:
        """Todos os eventos aceitos, na ordem em que chegaram (com repetidos, se houve reenvio)."""
        return [event for batch in self.batches for event in batch["events"]]  # type: ignore

    def start(self, port: int = 0) -> "FakeApi":
        api = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802 (nome exigido pela biblioteca)
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))).decode("utf-8"))
                api.headers.append({key.lower(): value for key, value in self.headers.items()})
                status = api.status
                if self.path != "/counts":
                    status = 404
                elif api.expected_token and self.headers.get("Authorization") != "Bearer " + api.expected_token:
                    status = 401
                elif api.unknown_vehicle:
                    status = 404
                elif status == 200 and any(event["boarded"] < 0 or event["alighted"] < 0 for event in body["events"]):
                    status = 400
                if status == 200:
                    api.batches.append(body)
                    if api.lose_answer:
                        status = 502
                answer = json.dumps({"accepted": len(body["events"]) if status == 200 else 0}).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(answer)))
                self.end_headers()
                self.wfile.write(answer)

            def log_message(self, *_args) -> None:
                pass

        self._server = HTTPServer(("127.0.0.1", port), Handler)
        self.port = self._server.server_address[1]
        # intervalo curto: sem ele, cada parada da API de mentira esperaria meio segundo
        self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        self._thread.start()
        return self

    @staticmethod
    def free_port() -> int:
        """Uma porta em que ninguém está ouvindo: serve de "API fora do ar"."""
        import socket

        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            return probe.getsockname()[1]

    def stop(self) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None
