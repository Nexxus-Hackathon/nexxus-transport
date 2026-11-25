"""Cenários da spec do contador a bordo: quem conta, quem não conta e o que vira evento."""
from __future__ import annotations

import os
import tempfile
import unittest

from counter.aggregate import Aggregator, iso_utc
from counter.line import LineCounter
from counter.pipeline import CounterPipeline
from counter.sources import SyntheticSource
from counter.store import EventStore
from counter.tracker import CentroidTracker


def box(x, y):
    """Caixa de uma pessoa com o centro em (x, y)."""
    return (x - 0.05, y - 0.08, x + 0.05, y + 0.08)


def walk(tracker, line, paths):
    """Anda com as pessoas quadro a quadro. `paths` é uma lista de trajetórias: cada uma, a lista de centros (ou None
    nos quadros em que o detector não viu a pessoa)."""
    for frame in range(max(len(path) for path in paths)):
        boxes = [box(*path[frame]) for path in paths if frame < len(path) and path[frame] is not None]
        line.update(tracker.update(boxes))


def steps(start, end, count=9, across=0.5):
    """Trajetória reta no eixo y, de `start` a `end`, em `count` quadros."""
    return [(across, start + (end - start) * index / (count - 1)) for index in range(count)]


class Clock(object):
    def __init__(self):
        self.now = 1796000000.0

    def __call__(self):
        return self.now


class CountingTest(unittest.TestCase):
    def test_crossing_inwards_counts_as_boarding(self):
        """Quem cruza a linha para dentro conta como embarque"""
        tracker, line = CentroidTracker(), LineCounter(0.5, "y", "after")
        walk(tracker, line, [steps(0.2, 0.8)])
        self.assertEqual((line.boarded, line.alighted), (1, 0))

    def test_crossing_outwards_counts_as_alighting(self):
        """Quem cruza a linha para fora conta como desembarque"""
        tracker, line = CentroidTracker(), LineCounter(0.5, "y", "after")
        walk(tracker, line, [steps(0.8, 0.2)])
        self.assertEqual((line.boarded, line.alighted), (0, 1))

    def test_line_can_be_vertical_and_inside_on_either_side(self):
        """A linha pode ser vertical e o interior pode ficar de qualquer lado"""
        tracker, line = CentroidTracker(), LineCounter(0.4, "x", "before")
        for index in range(9):
            line.update(tracker.update([box(0.8 - 0.07 * index, 0.5)]))
        self.assertEqual((line.boarded, line.alighted), (1, 0))

    def test_standing_on_the_line_is_not_counted_twice(self):
        """Quem para em cima da linha não é contado duas vezes"""
        tracker, line = CentroidTracker(), LineCounter(0.5, "y", "after", margin=0.05)
        # chega, balança em volta da linha por vários quadros e só então entra
        sway = [(0.5, y) for y in (0.48, 0.52, 0.49, 0.53, 0.47, 0.52, 0.5, 0.54, 0.46)]
        walk(tracker, line, [steps(0.2, 0.46, 5) + sway + steps(0.5, 0.8, 5)])
        self.assertEqual((line.boarded, line.alighted), (1, 0))

    def test_turning_back_before_the_line_is_not_counted(self):
        """Quem chega perto da linha e volta não é contado"""
        tracker, line = CentroidTracker(), LineCounter(0.5, "y", "after", margin=0.05)
        walk(tracker, line, [steps(0.2, 0.52, 6) + steps(0.52, 0.2, 6)])
        self.assertEqual((line.boarded, line.alighted), (0, 0))

    def test_boarding_then_alighting_counts_both(self):
        """Quem entra e depois sai conta um embarque e um desembarque"""
        tracker, line = CentroidTracker(), LineCounter(0.5, "y", "after")
        walk(tracker, line, [steps(0.2, 0.8) + steps(0.8, 0.2)])
        self.assertEqual((line.boarded, line.alighted), (1, 1))

    def test_two_people_passing_each_other_stay_two(self):
        """Duas pessoas que se cruzam continuam sendo duas"""
        tracker, line = CentroidTracker(), LineCounter(0.5, "y", "after")
        walk(tracker, line, [steps(0.2, 0.8, across=0.35), steps(0.8, 0.2, across=0.65)])
        self.assertEqual((line.boarded, line.alighted), (1, 1))

    def test_detector_miss_for_a_few_frames_does_not_duplicate(self):
        """Falha do detector por poucos quadros não duplica a pessoa"""
        tracker, line = CentroidTracker(max_distance=0.2, max_missed=8), LineCounter(0.5, "y", "after")
        path = steps(0.2, 0.8, 13)
        # some por três quadros bem em cima da linha
        path[5] = path[6] = path[7] = None
        walk(tracker, line, [path])
        self.assertEqual((line.boarded, line.alighted), (1, 0))

    def test_person_gone_for_long_is_a_new_person(self):
        """Quem some por muito tempo e reaparece é outra pessoa"""
        tracker = CentroidTracker(max_missed=2)
        first = tracker.update([box(0.5, 0.2)])[0].id
        for _ in range(3):
            tracker.update([])
        self.assertEqual(tracker.ids(), [])
        self.assertNotEqual(tracker.update([box(0.5, 0.2)])[0].id, first)

    def test_line_memory_does_not_grow_forever(self):
        """A memória da linha não cresce sem fim"""
        tracker, line = CentroidTracker(max_missed=1), LineCounter(0.5, "y", "after")
        for _ in range(20):
            walk(tracker, line, [steps(0.2, 0.8)])
            for _ in range(3):
                tracker.update([])
        line.forget_missing(tracker.ids())
        self.assertEqual(line._sides, {})
        self.assertEqual(line.boarded, 20)


class EventsTest(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.ids = iter("abcdefghij")
        self.aggregator = Aggregator(window_seconds=5, heartbeat_seconds=120, clock=self.clock, new_id=lambda: next(self.ids))

    def test_crossings_of_a_window_become_one_event(self):
        """As travessias de uma janela viram um evento só"""
        self.aggregator.add(2, 0)
        self.clock.now += 2
        self.aggregator.add(1, 1)
        self.assertIsNone(self.aggregator.poll())
        self.clock.now += 3
        event = self.aggregator.poll()
        self.assertEqual(event, {"id": "a", "at": iso_utc(self.clock.now), "boarded": 3, "alighted": 1})
        self.assertIsNone(self.aggregator.poll())

    def test_event_carries_only_numbers(self):
        """Só números saem do ônibus"""
        self.aggregator.add(1, 0)
        self.clock.now += 5
        event = self.aggregator.poll()
        self.assertEqual(sorted(event), ["alighted", "at", "boarded", "id"])
        self.assertRegex(event["at"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")

    def test_no_movement_sends_a_sign_of_life(self):
        """Sem movimento, o contador manda sinal de vida"""
        self.clock.now += 60
        self.assertIsNone(self.aggregator.poll())
        self.clock.now += 60
        self.assertEqual(self.aggregator.poll(), {"id": "a", "at": iso_utc(self.clock.now), "boarded": 0, "alighted": 0})
        self.clock.now += 119
        self.assertIsNone(self.aggregator.poll())

    def test_first_crossing_after_a_quiet_period_waits_for_its_window(self):
        """Depois de um tempo parado, a primeira travessia espera a janela dela"""
        self.clock.now += 30
        self.assertIsNone(self.aggregator.poll())
        self.aggregator.add(1, 0)
        self.assertIsNone(self.aggregator.poll())
        self.clock.now += 5
        self.assertEqual(self.aggregator.poll()["boarded"], 1)

    def test_shutting_down_closes_the_open_window(self):
        """Desligar fecha a janela aberta"""
        self.aggregator.add(0, 2)
        event = self.aggregator.poll(force=True)
        self.assertEqual((event["boarded"], event["alighted"]), (0, 2))
        self.assertIsNone(self.aggregator.poll(force=True))


class PipelineTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = os.path.join(self.folder.name, "counter.db")

    def test_recorded_people_are_all_counted(self):
        """Roda sem câmera, com pessoas inventadas, e conta todas"""
        for axis, inside in (("y", "after"), ("y", "before"), ("x", "after"), ("x", "before")):
            with self.subTest(axis=axis, inside=inside):
                path = os.path.join(self.folder.name, "%s-%s.db" % (axis, inside))
                store = EventStore(path)
                source = SyntheticSource(axis, inside, people=40, seed=7, fast=True)
                pipeline = CounterPipeline(CentroidTracker(), LineCounter(0.5, axis, inside), Aggregator(), store)
                for boxes in source.frames():
                    pipeline.process(boxes)
                pipeline.finish()
                self.assertEqual(source.boarded + source.alighted, 40)
                self.assertGreater(source.boarded, 0)
                self.assertGreater(source.alighted, 0)
                self.assertEqual(store.totals(), {"boarded": source.boarded, "alighted": source.alighted})
                store.close()

    def test_events_are_stored_before_any_upload(self):
        """Cada evento é gravado em disco antes de qualquer envio"""
        clock = Clock()
        store = EventStore(self.path)
        pipeline = CounterPipeline(CentroidTracker(), LineCounter(), Aggregator(5, 120, clock), store)
        for position in steps(0.2, 0.8):
            pipeline.process([box(*position)])
        clock.now += 5
        _, event = pipeline.process([])
        self.assertEqual(event["boarded"], 1)
        store.close()
        # outro processo (ou o mesmo, depois de religar) enxerga o evento
        again = EventStore(self.path)
        self.assertEqual([item["id"] for item in again.pending()], [event["id"]])
        again.close()


if __name__ == "__main__":
    unittest.main()
