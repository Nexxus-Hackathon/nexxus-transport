"""Cenários da spec do contador a bordo: a fila sem internet e o envio para a API."""
from __future__ import annotations

import logging
import os
import tempfile
import time
import unittest

from counter.__main__ import main
from counter.store import PENDING, REJECTED, SENT, EventStore
from counter.uploader import INVALID, MAX_BATCH, OK, RETRY, UploadLoop, Uploader

from .helpers import FakeApi


def event(number, boarded=1, alighted=0):
    return {"id": "e%02d" % number, "at": "2026-12-03T21:00:%02d.000Z" % number, "boarded": boarded, "alighted": alighted}


def wait_until(condition, seconds=5.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if condition():
            return True
        time.sleep(0.02)
    return False


class QueueTest(unittest.TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = os.path.join(self.folder.name, "counter.db")
        self.store = EventStore(self.path)
        self.addCleanup(self.store.close)
        self.api = FakeApi()
        self.addCleanup(self.api.stop)

    def uploader(self, url=None, token=""):
        return Uploader(url or self.api.url, "bus-1", token=token, timeout=2)

    def test_without_internet_counts_are_kept(self):
        """Sem internet, as contagens ficam guardadas"""
        down = self.uploader("http://127.0.0.1:%d" % FakeApi.free_port())
        for number in range(3):
            self.store.add(event(number))
        self.assertEqual(down.flush(self.store), RETRY)
        self.assertEqual(self.store.count(PENDING), 3)
        self.assertEqual(self.store.count(SENT), 0)

    def test_when_internet_returns_the_queue_goes_out_in_order(self):
        """Quando a internet volta, a fila sai em ordem"""
        port = FakeApi.free_port()
        uploader = self.uploader("http://127.0.0.1:%d" % port)
        # gravados fora de ordem, para valer a hora do evento e não a ordem de chegada
        for number in (2, 0, 1):
            self.store.add(event(number))
        self.assertEqual(uploader.flush(self.store), RETRY)

        self.api.start(port)
        self.assertEqual(uploader.flush(self.store), OK)
        self.assertEqual([item["id"] for item in self.api.events()], ["e00", "e01", "e02"])
        self.assertEqual(self.api.batches[0]["vehicleId"], "bus-1")
        self.assertEqual(self.store.count(PENDING), 0)
        self.assertEqual(self.store.count(SENT), 3)

    def test_restart_does_not_lose_counts(self):
        """Desligar e ligar não perde contagem"""
        self.store.add(event(1, boarded=4))
        self.store.close()
        # religou: outro processo abre o mesmo arquivo
        again = EventStore(self.path)
        self.addCleanup(again.close)
        self.assertEqual(again.pending(), [event(1, boarded=4)])
        self.api.start()
        self.assertEqual(self.uploader().flush(again), OK)
        self.assertEqual(self.api.events(), [event(1, boarded=4)])
        self.store = EventStore(self.path)
        self.addCleanup(self.store.close)

    def test_lost_answer_resends_with_the_same_id(self):
        """Resposta perdida: o reenvio leva o mesmo id, para a API não contar duas vezes"""
        self.api.start()
        self.api.lose_answer = True
        self.store.add(event(1))
        self.assertEqual(self.uploader().flush(self.store), RETRY)
        self.assertEqual(self.store.count(PENDING), 1)

        self.api.lose_answer = False
        self.assertEqual(self.uploader().flush(self.store), OK)
        self.assertEqual([item["id"] for item in self.api.events()], ["e01", "e01"])
        self.assertEqual(self.store.count(PENDING), 0)

    def test_same_event_stored_twice_is_one_event(self):
        """O mesmo evento gravado duas vezes é um evento só"""
        self.store.add(event(1, boarded=2))
        self.store.add(event(1, boarded=2))
        self.assertEqual(self.store.totals(), {"boarded": 2, "alighted": 0})

    def test_invalid_event_does_not_block_the_queue(self):
        """Evento inválido não trava a fila"""
        self.api.start()
        self.store.add(event(1))
        self.store.add(event(2, boarded=-1))
        self.store.add(event(3))
        self.assertEqual(self.uploader().post(self.store.pending()), INVALID)
        self.assertEqual(self.uploader().flush(self.store), OK)
        self.assertEqual([item["id"] for item in self.api.events()], ["e01", "e03"])
        self.assertEqual((self.store.count(SENT), self.store.count(REJECTED), self.store.count(PENDING)), (2, 1, 0))

    def test_unknown_vehicle_does_not_discard_counts(self):
        """Ônibus não cadastrado não descarta contagens"""
        self.api.start()
        self.api.unknown_vehicle = True
        for number in range(3):
            self.store.add(event(number))
        self.assertEqual(self.uploader().flush(self.store), RETRY)
        self.assertEqual((self.store.count(PENDING), self.store.count(REJECTED)), (3, 0))

    def test_only_the_counter_sends_counts(self):
        """Só o contador envia contagens"""
        self.api.expected_token = "segredo-do-contador"
        self.api.start()
        self.store.add(event(1))
        # sem o token, a API recusa e o evento continua na fila
        self.assertEqual(self.uploader().flush(self.store), RETRY)
        self.assertEqual(self.store.count(PENDING), 1)
        self.assertEqual(self.uploader(token="segredo-do-contador").flush(self.store), OK)
        self.assertEqual(self.api.headers[-1]["authorization"], "Bearer segredo-do-contador")
        self.assertEqual(self.store.count(SENT), 1)

    def test_lote_maior_que_o_limite_da_api_e_cortado(self) -> None:
        self.assertEqual(Uploader(self.api.url, "bus-1", batch_size=5000).batch_size, MAX_BATCH)
        self.assertEqual(Uploader(self.api.url, "bus-1", batch_size=0).batch_size, 1)

    def test_big_queue_goes_out_in_batches(self):
        """Fila grande sai em lotes"""
        self.api.start()
        for number in range(45):
            self.store.add({"id": "e%03d" % number, "at": "2026-12-03T21:%02d:00.000Z" % number, "boarded": 1, "alighted": 0})
        uploader = Uploader(self.api.url, "bus-1", timeout=2, batch_size=20)
        self.assertEqual(uploader.flush(self.store), OK)
        self.assertEqual([len(batch["events"]) for batch in self.api.batches], [20, 20, 5])
        self.assertEqual(self.store.count(SENT), 45)

    def test_api_down_does_not_stop_the_counting(self):
        """API fora do ar não para a contagem"""
        port = FakeApi.free_port()
        loop = UploadLoop(self.uploader("http://127.0.0.1:%d" % port), self.path, interval=0.05, max_wait=0.2)
        loop.start()
        self.addCleanup(loop.join, 5)
        self.addCleanup(loop.stop)
        # a contagem continua gravando enquanto o envio falha
        for number in range(5):
            self.store.add(event(number))
        self.assertTrue(wait_until(lambda: loop.last_result == RETRY))
        self.assertEqual(self.store.count(PENDING), 5)

        self.api.start(port)
        self.assertTrue(wait_until(lambda: self.store.count(PENDING) == 0))
        self.assertEqual(len(self.api.events()), 5)

    def test_from_source_to_api_in_one_command(self):
        """Roda com pessoas inventadas e entrega tudo à API em um comando"""
        self.api.start()
        arguments = ["--source", "synthetic", "--fast", "--people", "30", "--seed", "3", "--db", self.path, "--api", self.api.url, "--vehicle", "bus-2"]
        self.assertEqual(main(arguments), 0)
        boarded = sum(item["boarded"] for item in self.api.events())
        alighted = sum(item["alighted"] for item in self.api.events())
        self.assertEqual(boarded + alighted, 30)
        self.assertEqual(self.store.totals(), {"boarded": boarded, "alighted": alighted})
        self.assertEqual(self.store.count(PENDING), 0)
        self.assertEqual({batch["vehicleId"] for batch in self.api.batches}, {"bus-2"})

    def test_run_without_api_keeps_everything_for_later(self):
        """Sem endereço da API, conta e guarda para depois"""
        self.assertEqual(main(["--source", "synthetic", "--fast", "--people", "10", "--db", self.path]), 0)
        totals = self.store.totals()
        self.assertEqual(totals["boarded"] + totals["alighted"], 10)
        self.assertGreater(self.store.count(PENDING), 0)
        # na próxima vez, com a API no ar, o que ficou guardado sai
        self.api.start()
        self.assertEqual(main(["--source", "synthetic", "--fast", "--people", "0", "--db", self.path, "--api", self.api.url]), 0)
        self.assertEqual(self.store.count(PENDING), 0)
        sent = sum(item["boarded"] + item["alighted"] for item in self.api.events())
        self.assertEqual(sent, 10)


if __name__ == "__main__":
    unittest.main()
