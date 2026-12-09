"""Cenários da spec da validação em lote: manifesto, cache das caixas, contagem refeita, tabela, varredura e corte."""
from __future__ import annotations

import contextlib
import csv
import io
import json
import os
import tempfile
import unittest
from unittest import mock

from counter import validate
from counter.aggregate import Aggregator
from counter.line import LineCounter
from counter.pipeline import CounterPipeline
from counter.sources import SyntheticSource
from counter.store import EventStore
from counter.tracker import CentroidTracker


def box(x, y):
    return (x - 0.05, y - 0.08, x + 0.05, y + 0.08)


def walk(start, end, count=9, across=0.5):
    """Quadros de uma pessoa andando em linha reta no eixo y."""
    return [[box(across, start + (end - start) * index / (count - 1))] for index in range(count)]


class FakeFrame(object):
    shape = (480, 640, 3)

    def __init__(self, boxes):
        self.boxes = boxes


class FakeSource(object):
    def __init__(self, frames, fps=30.0):
        self._frames = frames
        self.fps = fps
        self.closed = False

    def frames(self):
        for boxes in self._frames:
            yield FakeFrame(boxes)

    def close(self):
        self.closed = True


class FakeDetector(object):
    def detect(self, frame):
        return frame.boxes


class Workshop(object):
    """Pasta temporária com vídeos de mentira (só bytes), um manifesto e um detector falso que anota as chamadas."""

    def __init__(self, test):
        self.dir = tempfile.mkdtemp()
        test.addCleanup(self._remove)
        self.clips = {}  # nome do vídeo -> quadros
        self.detectors_made = 0
        self.sources_made = 0
        self.fps = 30.0
        # sem --model na linha, usa este; None deixa a linha como foi escrita
        self.default_model = "m.tflite"

    def _remove(self):
        import shutil

        shutil.rmtree(self.dir, ignore_errors=True)

    def video(self, name, frames):
        with open(os.path.join(self.dir, name), "wb") as handle:
            handle.write(b"not a real video " + name.encode("utf-8"))
        self.clips[name] = frames

    def manifest(self, rows, header="video,boarded,alighted,condition,setup"):
        path = os.path.join(self.dir, "manifest.csv")
        with open(path, "w", encoding="utf-8", newline="") as handle:
            handle.write(header + "\n")
            for row in rows:
                handle.write(row + "\n")
        return path

    def raw_manifest(self, data):
        """Manifesto gravado byte a byte, como uma planilha o exporta."""
        path = os.path.join(self.dir, "manifest.csv")
        with open(path, "wb") as handle:
            handle.write(data)
        return path

    def detector_factory(self, model, threshold, edgetpu):
        self.detectors_made += 1
        return FakeDetector()

    def source_factory(self, path):
        self.sources_made += 1
        return FakeSource(self.clips[os.path.basename(path)], self.fps)

    def _real_models(self, arguments):
        """O modelo passado precisa existir como arquivo: cria um vazio na pasta (nomes que começam com 'missing' ficam de fora)."""
        arguments = list(arguments)
        for index, value in enumerate(arguments[:-1]):
            if value == "--model" and not arguments[index + 1].startswith("missing"):
                target = os.path.join(self.dir, "models", os.path.basename(arguments[index + 1]))
                os.makedirs(os.path.dirname(target), exist_ok=True)
                open(target, "ab").close()
                arguments[index + 1] = target
        return arguments

    def run(self, *arguments):
        """Roda a linha de comando. Devolve (código, o que saiu, o que foi para o erro padrão)."""
        out, err = io.StringIO(), io.StringIO()
        if self.default_model and "--model" not in arguments and "--manifest" in arguments:
            arguments = arguments + ("--model", self.default_model)
        arguments = self._real_models(arguments)
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                code = validate.main(list(arguments), self.detector_factory, self.source_factory)
            except SystemExit as exit_:
                code = exit_.code
        return code, out.getvalue(), err.getvalue()

    def report(self, *arguments):
        code, out, err = self.run(*arguments)
        assert code == 0, err
        return json.loads(out)


def boarding():
    return walk(0.2, 0.8)


def alighting():
    return walk(0.8, 0.2)


def early_stop():
    """Pessoa que entra, mas a linha em 0,5 não vê: anda só até 0,45."""
    return walk(0.2, 0.45)


class ManifestTest(unittest.TestCase):
    def setUp(self):
        self.shop = Workshop(self)
        self.shop.video("a.mp4", boarding())

    def test_manifest_is_read_and_checked(self):
        """Manifesto lido e conferido"""
        self.shop.video("b.mp4", boarding())
        path = self.shop.manifest(["a.mp4,1,0", "b.mp4, 2 ,3,porta cheia,lado"], header="video,boarded,alighted,condition,setup")
        clips = validate.read_manifest(path)
        self.assertEqual((clips[0].condition, clips[0].setup), ("geral", "padrao"))
        self.assertEqual((clips[1].condition, clips[1].setup, clips[1].manual_in, clips[1].manual_out), ("porta cheia", "lado", 2, 3))
        self.assertEqual(clips[1].path, os.path.join(self.shop.dir, "b.mp4"))

    def test_manifest_problems_name_the_row_and_nothing_is_processed(self):
        """Manifesto lido e conferido: erro nomeia a linha, sai com 2 e não processa nada"""
        cases = [
            (["a.mp4,1,0", "b.mp4,1,0"], "video,boarded,alighted", "row 3 (b.mp4)"),
            (["a.mp4,1,0", "a.mp4,-1,0"], "video,boarded,alighted", "row 3"),
            (["a.mp4,1.5,0"], "video,boarded,alighted", "row 2"),
            (["a.mp4,1,x"], "video,boarded,alighted", "alighted"),
            (["a.mp4,1"], "video,boarded", "alighted"),
            (["a.mp4,1,0,z"], "video,boarded,alighted,axis", "row 2"),
        ]
        for rows, header, expected in cases:
            path = self.shop.manifest(rows, header=header)
            code, out, err = self.shop.run("--manifest", path, "--model", "m.tflite")
            self.assertEqual(code, 2, rows)
            self.assertIn(expected, err)
            self.assertEqual(out, "")
        self.assertEqual(self.shop.detectors_made, 0)
        self.assertFalse(os.path.exists(os.path.join(self.shop.dir, ".validate-cache")))


    def test_spreadsheet_exports_are_read(self):
        """Manifesto lido e conferido: planilha com ponto e vírgula, vírgula decimal e acento, em UTF-8 ou Windows-1252"""
        text = u"Video;Boarded;Alighted;Condition;Setup;Line;Inside\r\na.mp4;1;0;fila única;porta;0,55;After\r\n;;;;;;\r\n"
        for data in (b"\xef\xbb\xbf" + text.encode("utf-8"), text.encode("cp1252"), text.encode("utf-16")):
            clips = validate.read_manifest(self.shop.raw_manifest(data))
            self.assertEqual(len(clips), 1)
            self.assertEqual((clips[0].condition, clips[0].setup, clips[0].manual_in), (u"fila única", "porta", 1))
            self.assertEqual(clips[0].overrides, {"position": 0.55, "inside": "after"})
            self.assertEqual(clips[0].row, 2)
        tabbed = validate.read_manifest(self.shop.raw_manifest(b"video\tboarded\talighted\tmargin\r\na.mp4\t1\t0\t0,1\r\n"))
        self.assertEqual((tabbed[0].manual_in, tabbed[0].overrides), (1, {"margin": 0.1}))

    def test_what_cannot_be_understood_is_refused_not_ignored(self):
        """Manifesto lido e conferido: coluna desconhecida, repetida ou célula sobrando dá erro em vez de ser ignorada"""
        cases = [
            (["a.mp4,1,0,cheio"], "video,boarded,alighted,condicao", "unknown column(s): condicao"),
            (["a.mp4,1,0,0,05"], "video,boarded,alighted,margin", "more cells than the header"),
            (["a.mp4,1,0,0,05"], "video,boarded,alighted,margin,", "column with no name"),
            (["a.mp4,1,0,cheio,ok"], "video,boarded,alighted,,notes", "column with no name"),
            (["a.mp4,1,0,2"], "video,boarded,alighted,boarded", "repeats the column(s): boarded"),
            (["a.mp4,1,0,nan"], "video,boarded,alighted,margin", "'margin' must be a number"),
            (["a.mp4,1,0,inf"], "video,boarded,alighted,line", "'line' must be a number"),
        ]
        for rows, header, expected in cases:
            code, out, err = self.shop.run("--manifest", self.shop.manifest(rows, header=header))
            self.assertEqual(code, 2, rows)
            self.assertIn(expected, err)
            self.assertEqual(out, "")
        code, _, err = self.shop.run("--manifest", self.shop.raw_manifest(b"\r\n\r\n"))
        self.assertEqual(code, 2)
        self.assertIn("is empty", err)
        self.assertEqual(self.shop.detectors_made, 0)

    def test_same_video_twice_with_the_same_line_is_refused(self):
        """Manifesto lido e conferido: o mesmo vídeo duas vezes com a mesma linha é recusado, para não contar em dobro"""
        header = "video,boarded,alighted,condition,setup,line"
        repeated = self.shop.manifest(["a.mp4,1,0,dia,s,0.5", "./a.mp4,1,0,noite,s,0.50"], header=header)
        for extra in ([], ["--per-video"]):
            code, out, err = self.shop.run("--manifest", repeated, *extra)
            self.assertEqual(code, 2)
            self.assertIn("row 3", err)
            self.assertIn("already in row 2", err)
            self.assertEqual(out, "")
        # sem linha própria as duas linhas também são iguais, e a varredura não aceita linha própria: nunca repete
        plain = self.shop.manifest(["a.mp4,1,0,dia,s", "a.mp4,1,0,noite,s"])
        for mode in ("--sweep", "--holdout"):
            code, _, err = self.shop.run("--manifest", plain, mode)
            self.assertEqual(code, 2)
            self.assertIn("already in row 2", err)
        self.assertEqual(self.shop.detectors_made, 0)

        # o que conta é a linha que vale, não o que está escrito: a célula vazia usa a linha da linha de comando
        implied = self.shop.manifest(["a.mp4,1,0,dia,s,", "a.mp4,1,0,dia,s,0.5"], header=header)
        code, _, err = self.shop.run("--manifest", implied)
        self.assertEqual(code, 2)
        self.assertIn("already in row 2", err)
        self.assertEqual(self.shop.detectors_made, 0)
        self.assertEqual(self.shop.report("--manifest", implied, "--line", "0.4", "--format", "json")["tables"]["total"]["clips"], 2)

        # com linhas diferentes é uma comparação de linhas no mesmo vídeo: vale, e o relatório avisa do total
        compared = self.shop.manifest(["a.mp4,1,0,dia,s,0.5", "a.mp4,1,0,dia,s,0.4"], header=header)
        data = self.shop.report("--manifest", compared, "--format", "json")
        self.assertEqual(data["tables"]["total"]["clips"], 2)
        self.assertTrue(any("a.mp4" in note and "once per row" in note for note in data["notes"]))


class CacheTest(unittest.TestCase):
    def setUp(self):
        self.shop = Workshop(self)
        self.shop.video("a.mp4", boarding())
        self.shop.video("b.mp4", alighting())
        self.manifest = self.shop.manifest(["a.mp4,1,0", "b.mp4,0,1"])

    def test_detection_runs_once_per_video(self):
        """Detecção uma vez por vídeo"""
        self.shop.report("--manifest", self.manifest, "--model", "models/m.tflite", "--format", "json")
        self.assertEqual((self.shop.detectors_made, self.shop.sources_made), (1, 2))

        # segunda vez: o cache vale, então nem o modelo nem o vídeo são abertos (e nem precisa de --model)
        self.shop.default_model = None
        self.shop.report("--manifest", self.manifest, "--format", "json")
        self.shop.report("--manifest", self.manifest, "--model", "models/m.tflite", "--format", "json")
        self.assertEqual((self.shop.detectors_made, self.shop.sources_made), (1, 2))

    def test_cache_holds_only_numbers_and_is_keyed_by_the_inputs(self):
        """Detecção uma vez por vídeo: o cache guarda só números e muda com o vídeo, o modelo e o limiar"""
        self.shop.report("--manifest", self.manifest, "--model", "models/m.tflite", "--format", "json")
        cache = os.path.join(self.shop.dir, ".validate-cache")
        names = os.listdir(cache)
        self.assertEqual(len(names), 2)
        for name in names:
            self.assertTrue(name.endswith(".json"))
            with open(os.path.join(cache, name), encoding="utf-8") as handle:
                data = json.load(handle)
            self.assertEqual((data["fps"], data["frame_count"], data["width"], data["height"]), (30.0, 9, 640, 480))
            self.assertEqual((data["model"], data["threshold"]), ("m.tflite", 0.5))
            self.assertEqual(len(data["boxes"]), 9)
            self.assertEqual(len(data["boxes"][0][0]), 4)
            for value in data["boxes"][0][0]:
                self.assertIsInstance(value, float)

        # outro modelo, outro limiar, vídeo mexido: cada um refaz a detecção
        self.shop.report("--manifest", self.manifest, "--model", "other.tflite", "--format", "json")
        self.assertEqual(self.shop.sources_made, 4)
        self.shop.report("--manifest", self.manifest, "--model", "other.tflite", "--threshold", "0.4", "--format", "json")
        self.assertEqual(self.shop.sources_made, 6)
        video = os.path.join(self.shop.dir, "a.mp4")
        info = os.stat(video)
        os.utime(video, ns=(info.st_atime_ns, info.st_mtime_ns + 5000000000))
        self.shop.report("--manifest", self.manifest, "--model", "other.tflite", "--threshold", "0.4", "--format", "json")
        self.assertEqual(self.shop.sources_made, 7)

    def test_model_replaced_under_the_same_name_is_detected_again(self):
        """Detecção uma vez por vídeo: modelo trocado com o mesmo nome refaz a detecção"""
        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        self.assertEqual(self.shop.sources_made, 2)
        with open(os.path.join(self.shop.dir, "models", "m.tflite"), "wb") as handle:
            handle.write(b"other weights")
        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        self.assertEqual(self.shop.sources_made, 4)
        # o cache antigo foi substituído: sem --model, vale o do modelo novo, e nada é detectado de novo
        self.assertEqual(len(os.listdir(os.path.join(self.shop.dir, ".validate-cache"))), 2)
        self.shop.default_model = None
        data = self.shop.report("--manifest", self.manifest, "--format", "json")
        self.assertEqual(self.shop.sources_made, 4)
        self.assertIn("Detections from the model: m.tflite.", data["settings"])

    def test_model_path_that_does_not_exist_is_refused_even_with_saved_detections(self):
        """Detecção uma vez por vídeo: --model que não existe é erro mesmo com detecções guardadas"""
        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        code, out, err = self.shop.run("--manifest", self.manifest, "--model", "missing/m.tflite")
        self.assertEqual((code, out), (2, ""))
        self.assertIn("Model file not found", err)

    def test_saved_detections_from_two_model_files_are_not_mixed(self):
        """Detecção uma vez por vídeo: sem --model, detecções de dois arquivos de modelo não se misturam"""
        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        with open(os.path.join(self.shop.dir, "models", "m.tflite"), "wb") as handle:
            handle.write(b"other weights")
        # só um dos vídeos é detectado de novo com o modelo trocado
        self.shop.report("--manifest", self.shop.manifest(["a.mp4,1,0"]), "--model", "m.tflite", "--format", "json")
        self.shop.default_model = None
        code, out, err = self.shop.run("--manifest", self.shop.manifest(["a.mp4,1,0", "b.mp4,0,1"]))
        self.assertEqual((code, out), (2, ""))
        self.assertIn("different models", err)
        # com --model, tudo passa a vir do mesmo arquivo
        self.shop.default_model = "m.tflite"
        self.shop.report("--manifest", self.manifest, "--format", "json")
        self.shop.default_model = None
        self.shop.report("--manifest", self.manifest, "--format", "json")

    def test_broken_cache_file_is_detected_again(self):
        """Detecção uma vez por vídeo: arquivo de cache estragado não é usado"""
        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        cache = os.path.join(self.shop.dir, ".validate-cache")
        for name, text in zip(sorted(os.listdir(cache)), ("{ not json", json.dumps({"version": 1, "boxes": []}))):
            with open(os.path.join(cache, name), "w", encoding="utf-8") as handle:
                handle.write(text)
        self.shop.default_model = None
        code, _, err = self.shop.run("--manifest", self.manifest)
        self.assertEqual(code, 2)
        self.assertIn("--model is required", err)
        self.shop.default_model = "m.tflite"
        data = self.shop.report("--manifest", self.manifest, "--format", "json")
        self.assertEqual(self.shop.sources_made, 4)
        self.assertEqual((data["tables"]["total"]["auto_in"], data["tables"]["total"]["auto_out"]), (1, 1))

    def test_video_without_frames_names_the_row(self):
        """Detecção uma vez por vídeo: vídeo sem quadros dá erro com a linha do manifesto"""
        self.shop.video("empty.mp4", [])
        code, out, err = self.shop.run("--manifest", self.shop.manifest(["a.mp4,1,0", "empty.mp4,0,0"]))
        self.assertEqual((code, out), (2, ""))
        self.assertIn("row 3 (empty.mp4)", err)
        self.assertIn("no frames", err)

    def test_missing_model_is_only_a_problem_without_cache(self):
        """Detecção uma vez por vídeo: sem cache válido, --model é obrigatório"""
        self.shop.default_model = None
        code, _, err = self.shop.run("--manifest", self.manifest)
        self.assertEqual(code, 2)
        self.assertIn("--model", err)
        self.assertEqual(self.shop.sources_made, 0)

    def test_unusable_model_is_a_clear_error(self):
        """Detecção uma vez por vídeo: modelo ausente ou que não carrega dá mensagem clara e código 2"""
        code, _, err = self.shop.run("--manifest", self.manifest, "--model", "missing.tflite")
        self.assertEqual(code, 2)
        self.assertIn("Model file not found", err)

        def broken(model, threshold, edgetpu):
            raise ImportError("No TensorFlow Lite runtime found")

        def not_a_detection_model(model, threshold, edgetpu):
            raise RuntimeError("Encountered unresolved custom op: edgetpu-custom-op")

        for factory in (broken, not_a_detection_model):
            self.shop.detector_factory = factory
            code, _, err = self.shop.run("--manifest", self.manifest, "--model", "m.tflite")
            self.assertEqual(code, 2)
            self.assertIn("Could not load the model", err)
        self.assertEqual(self.shop.sources_made, 0)

    def test_unwritable_output_is_a_clear_error_before_detection(self):
        """Saída para colar: --output numa pasta que não existe falha antes de detectar"""
        target = os.path.join(self.shop.dir, "nope", "o.txt")
        code, _, err = self.shop.run("--manifest", self.manifest, "--output", target)
        self.assertEqual(code, 2)
        self.assertIn("folder does not exist", err)
        self.assertEqual(self.shop.sources_made, 0)

    def test_same_video_in_several_rows_is_detected_once(self):
        """Detecção uma vez por vídeo: o mesmo arquivo em duas linhas é detectado uma vez"""
        manifest = self.shop.manifest(["a.mp4,1,0,dia,s,0.5", "a.mp4,1,0,dia,s,0.45"], header="video,boarded,alighted,condition,setup,line")
        data = self.shop.report("--manifest", manifest, "--format", "json")
        self.assertEqual(self.shop.sources_made, 1)
        self.assertEqual(self.shop.detectors_made, 1)
        self.assertEqual(data["tables"]["total"]["auto_in"], 2)

    def test_cache_folder_can_be_chosen(self):
        """Detecção uma vez por vídeo: a pasta do cache pode ser escolhida"""
        elsewhere = os.path.join(self.shop.dir, "mine")
        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--cache", elsewhere, "--format", "json")
        self.assertEqual(len(os.listdir(elsewhere)), 2)
        self.assertFalse(os.path.exists(os.path.join(self.shop.dir, ".validate-cache")))


class ReplayTest(unittest.TestCase):
    def test_totals_equal_the_counter_pipeline(self):
        """Contagem refeita a partir das caixas"""
        source = SyntheticSource("y", "after", people=8, seed=3, fast=True)
        frames = [list(boxes) for boxes in source.frames()]
        self.assertGreater(source.boarded + source.alighted, 0)

        line = LineCounter(0.5, "y", "after", 0.05)
        directory = tempfile.mkdtemp()
        self.addCleanup(__import__("shutil").rmtree, directory, True)
        store = EventStore(os.path.join(directory, "q.db"))
        pipeline = CounterPipeline(CentroidTracker(0.2, 8), line, Aggregator(5.0, 120.0), store)
        for boxes in frames:
            pipeline.process(boxes)
        pipeline.finish()
        store.close()

        again = validate.count_boxes(frames, validate.LineSetting(0.5, "y", "after", 0.05), 0.2, 8)
        self.assertEqual(again, (line.boarded, line.alighted))
        self.assertEqual(again, (source.boarded, source.alighted))

    def test_defaults_match_the_counter(self):
        """Contagem refeita a partir das caixas: sem opções, a linha e o rastreador são os do contador"""
        from counter.__main__ import parse_args as counter_args

        counter = counter_args(["--source", "synthetic"])
        mine = validate.parse_args(["--manifest", "m.csv"])
        for name in ("threshold", "edgetpu", "max_distance", "max_missed"):
            self.assertEqual(getattr(mine, name), getattr(counter, name), name)
        clip = validate.Clip(2, "a.mp4", "a.mp4", "geral", "padrao", 0, 0, {}, "")
        self.assertEqual(validate._setting_for(clip, mine), validate.LineSetting(counter.line, counter.axis, counter.inside, counter.margin))

    def test_tracker_options_reach_the_tracker_unchanged(self):
        """Contagem refeita a partir das caixas: --max-missed vale como no contador"""
        # a pessoa some por dois quadros e reaparece do outro lado da linha
        frames = [[box(0.5, 0.3)], [], [], [box(0.5, 0.6)]]
        setting = validate.LineSetting(0.5, "y", "after", 0.05)
        self.assertEqual(validate.count_boxes(frames, setting, 0.2, 2), (1, 0))
        # esquecida depois de um quadro, ela volta como outra pessoa, que não cruzou a linha
        self.assertEqual(validate.count_boxes(frames, setting, 0.2, 1), (0, 0))

    def test_last_frame_is_replayed(self):
        """Contagem refeita a partir das caixas: o último quadro do vídeo entra na conta"""
        frames = walk(0.2, 0.6, count=5)  # só no último quadro a pessoa sai da faixa da linha
        setting = validate.LineSetting(0.5, "y", "after", 0.05)
        self.assertEqual(validate.count_boxes(frames, setting, 0.2, 8), (1, 0))
        self.assertEqual(validate.count_boxes(frames[:-1], setting, 0.2, 8), (0, 0))

    def test_totals_come_out_of_the_cache_the_same(self):
        """Contagem refeita a partir das caixas: ler do cache não muda o total"""
        shop = Workshop(self)
        shop.video("a.mp4", boarding() + alighting() + boarding())
        manifest = shop.manifest(["a.mp4,2,1"])
        first = shop.report("--manifest", manifest, "--model", "m.tflite", "--format", "json")
        shop.default_model = None
        second = shop.report("--manifest", manifest, "--format", "json")
        self.assertEqual(first["tables"]["total"], second["tables"]["total"])
        self.assertEqual((first["tables"]["total"]["auto_in"], first["tables"]["total"]["auto_out"]), (2, 1))


class TableTest(unittest.TestCase):
    def setUp(self):
        self.shop = Workshop(self)
        self.shop.video("a.mp4", boarding() + alighting())  # conta 1 e 1
        self.shop.video("b.mp4", boarding())  # conta 1 e 0
        self.shop.video("c.mp4", early_stop())  # conta 0 e 0
        self.manifest = self.shop.manifest(["a.mp4,1,1,dia,p", "b.mp4,2,0,dia,p", "c.mp4,0,0,noite,p"])

    def test_error_table_per_condition(self):
        """Tabela de erro por condição"""
        data = self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        by_name = {row["name"]: row for row in data["tables"]["conditions"]}
        day = by_name["dia"]
        self.assertEqual((day["clips"], day["manual_in"], day["manual_out"], day["auto_in"], day["auto_out"]), (2, 3, 1, 2, 1))
        self.assertAlmostEqual(day["error_in_percent"], 100.0 / 3)
        self.assertEqual(day["error_out_percent"], 0.0)
        self.assertEqual((day["diff_in"], day["diff_out"], day["net_drift"]), (-1, 0, -1))
        night = by_name["noite"]
        self.assertIsNone(night["error_in_percent"])
        self.assertIsNone(night["error_out_percent"])
        total = data["tables"]["total"]
        self.assertEqual((total["name"], total["clips"], total["manual_in"], total["auto_in"]), ("TOTAL", 3, 3, 2))
        self.assertNotIn("videos", data["tables"])

    def test_net_drift_is_automatic_net_minus_manual_net(self):
        """Tabela de erro por condição: desvio líquido"""
        row = validate._row("x", [{"manual_in": 10, "manual_out": 4, "auto_in": 9, "auto_out": 6}])
        self.assertEqual(row["net_drift"], (9 - 6) - (10 - 4))
        self.assertEqual((row["diff_in"], row["diff_out"]), (-1, 2))

    def test_absolute_error_does_not_cancel_between_clips(self):
        """Tabela de erro por condição: no erro absoluto, falta em um clipe não cancela sobra em outro"""
        row = validate._row("x", [
            {"manual_in": 2, "manual_out": 0, "auto_in": 1, "auto_out": 0},
            {"manual_in": 1, "manual_out": 1, "auto_in": 2, "auto_out": 1},
        ])
        self.assertEqual(row["error_in_percent"], 0.0)
        self.assertEqual(row["diff_in"], 0)
        self.assertAlmostEqual(row["abs_error_percent"], 2 * 100.0 / 4)
        self.assertIsNone(validate._row("x", [{"manual_in": 0, "manual_out": 0, "auto_in": 1, "auto_out": 0}])["abs_error_percent"])
        data = self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        self.assertAlmostEqual(data["tables"]["total"]["abs_error_percent"], 1 * 100.0 / 4)

    def test_text_table_shows_na_signs_and_total(self):
        """Tabela de erro por condição: texto alinhado com n/a, sinais e TOTAL"""
        code, out, _ = self.shop.run("--manifest", self.manifest, "--model", "m.tflite")
        self.assertEqual(code, 0)
        self.assertIn("n/a", out)
        self.assertIn("-1", out)
        self.assertIn("TOTAL", out)
        self.assertNotIn("Per clip", out)

    def test_per_video_rows_have_frame_rate_size_and_duration(self):
        """Tabela de erro por condição: --per-video traz uma linha por vídeo"""
        data = self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json", "--per-video")
        videos = data["tables"]["videos"]
        self.assertEqual(len(videos), 3)
        first = videos[0]
        self.assertEqual((first["fps"], first["frames"], first["resolution"]), (30.0, 18, "640x480"))
        self.assertAlmostEqual(first["duration_s"], 18 / 30.0)
        code, out, _ = self.shop.run("--manifest", self.manifest, "--per-video")
        self.assertIn("Per clip", out)
        self.assertIn("640x480", out)
        self.assertIn("y=0.50 inside=after margin=0.05", out.split("Per clip")[1])


class SweepTest(unittest.TestCase):
    def setUp(self):
        self.shop = Workshop(self)
        self.shop.video("a.mp4", early_stop())
        self.shop.video("b.mp4", early_stop())
        self.manifest = self.shop.manifest(["a.mp4,1,0,x,p", "b.mp4,1,0,x,p"])

    def test_sweep_picks_the_line_with_the_smallest_error(self):
        """Varredura da linha"""
        plain = self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        self.assertEqual(plain["tables"]["total"]["auto_in"], 0)
        code, out, _ = self.shop.run("--manifest", self.manifest, "--sweep")
        self.assertEqual(code, 0)
        self.assertIn("Setup 'p': y=0.35 inside=after", out)
        self.assertIn("total absolute error 0 over 2 clips", out)
        self.assertIn("not an independent accuracy figure", out)
        data = self.shop.report("--manifest", self.manifest, "--sweep", "--format", "json")
        self.assertEqual((data["tables"]["total"]["auto_in"], data["tables"]["total"]["diff_in"]), (2, 0))
        self.assertEqual(len(data["warnings"]), 1)

    def test_sweep_can_be_narrowed_and_ties_go_to_the_middle(self):
        """Varredura da linha: --axis e --inside estreitam; empate vai para o mais perto de 0,5"""
        settings = validate.sweep_settings(0.05, ("y", "x"), ("after", "before"))
        self.assertEqual(len(settings), 13 * 4)
        self.assertEqual((settings[0].position, settings[-1].position), (0.2, 0.8))
        zero = {setting: (0, 0) for setting in settings}
        chosen, error = validate.choose_setting(settings, [zero], [(0, 0)])
        self.assertEqual((chosen.position, chosen.axis, chosen.inside, error), (0.5, "y", "after", 0))
        narrowed = validate.sweep_settings(0.05, ("x",), ("before",))
        chosen, _ = validate.choose_setting(narrowed, [{s: (0, 0) for s in narrowed}], [(0, 0)])
        self.assertEqual((chosen.axis, chosen.inside), ("x", "before"))
        code, out, _ = self.shop.run("--manifest", self.manifest, "--sweep", "--axis", "x", "--inside", "before")
        self.assertIn("axes x, inside before", out)

    def test_sweep_error_sums_both_directions_over_the_clips_of_a_setup(self):
        """Varredura da linha: erro absoluto somado, por setup"""
        settings = validate.sweep_settings(0.05, ("y",), ("after",))
        near, far = settings[0], settings[-1]
        counts = [{s: (1, 0) if s == near else (0, 0) for s in settings}, {s: (0, 2) if s == far else (0, 0) for s in settings}]
        chosen, error = validate.choose_setting(settings, counts, [(1, 0), (0, 0)])
        # em `near` o erro é 0 + 0; em `far` é 1 + 2; nos demais 1 + 0
        self.assertEqual((chosen, error), (near, 0))

    def test_sweep_reports_the_positions_it_really_tried(self):
        """Varredura da linha: com a faixa larga, o relatório diz as posições que couberam"""
        data = self.shop.report("--manifest", self.manifest, "--sweep", "--margin", "0.3", "--format", "json")
        self.assertTrue(data["settings"][0].startswith("Sweep: line 0.35 to 0.65,"), data["settings"][0])

    def test_sweep_is_per_setup(self):
        """Varredura da linha: cada setup recebe a sua linha"""
        self.shop.video("c.mp4", boarding())
        manifest = self.shop.manifest(["a.mp4,1,0,x,p", "b.mp4,1,0,x,p", "c.mp4,1,0,y,q"])
        code, out, _ = self.shop.run("--manifest", manifest, "--sweep")
        self.assertIn("Setup 'p': y=0.35", out)
        self.assertIn("Setup 'q': y=0.50", out)

    def test_line_option_is_not_part_of_the_sweep(self):
        """Varredura da linha: --line fica de fora da varredura"""
        data = self.shop.report("--manifest", self.manifest, "--sweep", "--line", "0.97", "--format", "json")
        self.assertTrue(any(line.startswith("Sweep:") for line in data["settings"]))
        code, _, err = self.shop.run("--manifest", self.manifest, "--line", "0.97")
        self.assertEqual(code, 2)
        self.assertIn("row 2", err)

    def test_sweep_does_not_choose_the_interior_side(self):
        """Varredura da linha: o lado de dentro não é escolhido pela varredura, e contagem invertida vira aviso"""
        self.shop.video("out1.mp4", alighting())
        self.shop.video("out2.mp4", alighting())
        # contados à mão como embarques: com o lado de dentro trocado a conta fecharia
        manifest = self.shop.manifest(["out1.mp4,1,0,x,p", "out2.mp4,1,0,x,p"])
        data = self.shop.report("--manifest", manifest, "--sweep", "--format", "json")
        self.assertIn("inside after", [line for line in data["settings"] if line.startswith("Sweep:")][0])
        # a varredura não inverte o sentido: nenhuma linha conta embarque, e a que erra menos não conta ninguém
        self.assertEqual(data["tables"]["total"]["auto_in"], 0)
        self.assertTrue(any("look swapped" in note and "'p'" in note for note in data["notes"]))
        held = self.shop.report("--manifest", manifest, "--holdout", "--format", "json")
        self.assertEqual(held["tables"]["total"]["auto_in"], 0)
        self.assertTrue(any("look swapped" in note for note in held["notes"]))
        # o lado certo é informado por quem instalou a câmera
        fixed = self.shop.report("--manifest", manifest, "--sweep", "--inside", "before", "--format", "json")
        self.assertEqual((fixed["tables"]["total"]["auto_in"], fixed["tables"]["total"]["auto_out"]), (2, 0))
        self.assertEqual(fixed["notes"], [])
        # fora da varredura o aviso é o mesmo
        plain = self.shop.report("--manifest", manifest, "--format", "json")
        self.assertTrue(any("look swapped" in note for note in plain["notes"]))

    def test_swapped_side_is_only_named_when_the_hand_count_has_a_direction(self):
        """Varredura da linha: com entradas e saídas quase iguais, erro de contagem não é chamado de lado invertido"""
        self.assertTrue(validate.looks_swapped([(5, 0)], 10, 0))
        self.assertTrue(validate.looks_swapped([(5, 0)], 5, 0))  # a varredura preferiu uma linha que não conta ninguém
        self.assertTrue(validate.looks_swapped([(6, 2), (7, 3)], 16, 1))
        # a troca explica pouco do erro
        self.assertFalse(validate.looks_swapped([(5, 0)], 2, 1))
        self.assertFalse(validate.looks_swapped([(5, 0)], 3, 2))
        # entra e sai quase igual: a troca quase não muda os números
        self.assertFalse(validate.looks_swapped([(6, 8), (7, 8)], 5, 2))
        self.assertFalse(validate.looks_swapped([(4, 4)], 8, 0))

    def test_sweep_refuses_rows_with_their_own_line(self):
        """Varredura da linha: linha própria no manifesto não se mistura com a varredura"""
        path = self.shop.manifest(["a.mp4,1,0,x,p,0.4"], header="video,boarded,alighted,condition,setup,line")
        code, _, err = self.shop.run("--manifest", path, "--sweep")
        self.assertEqual(code, 2)
        self.assertIn("--sweep", err)


class HoldoutTest(unittest.TestCase):
    def setUp(self):
        self.shop = Workshop(self)
        for name in ("a.mp4", "b.mp4", "c.mp4"):
            self.shop.video(name, early_stop())
        self.shop.video("solo.mp4", boarding())
        self.manifest = self.shop.manifest(["a.mp4,1,0,x,p", "b.mp4,1,0,x,p", "c.mp4,1,0,x,p", "solo.mp4,1,0,x,alone"])

    def test_each_clip_is_counted_with_a_line_tuned_on_the_others(self):
        """Validação cruzada deixando um vídeo de fora"""
        data = self.shop.report("--manifest", self.manifest, "--holdout", "--per-video", "--format", "json")
        videos = {row["name"].split(" / ")[1]: row for row in data["tables"]["videos"]}
        self.assertEqual(sorted(videos), ["a.mp4", "b.mp4", "c.mp4"])
        for row in videos.values():
            self.assertEqual(row["line"], "y=0.35 inside=after margin=0.05")
            self.assertEqual(row["auto_in"], 1)
        self.assertEqual(data["tables"]["total"]["clips"], 3)

    def test_held_out_clip_does_not_choose_its_own_line(self):
        """Validação cruzada deixando um vídeo de fora: o vídeo de fora não entra na escolha da linha"""
        # três pessoas lado a lado que só uma linha perto de 0,65 conta: este vídeo pesa mais que os outros dois juntos
        self.shop.video("late.mp4", [[box(across, 0.55 + 0.25 * step / 8) for across in (0.3, 0.5, 0.7)] for step in range(9)])
        manifest = self.shop.manifest(["a.mp4,1,0,x,p", "b.mp4,1,0,x,p", "late.mp4,3,0,x,p"])
        tuned = self.shop.report("--manifest", manifest, "--sweep", "--format", "json")
        # afinada em todos, a linha vai para onde o vídeo mais pesado manda e conta as três pessoas dele
        self.assertIn("Setup 'p': y=0.65", tuned["settings"][1])
        self.assertEqual(tuned["tables"]["total"]["auto_in"], 3)
        # de fora, ele recebe a linha dos outros dois, que não o conta; e os outros recebem a dele
        held = self.shop.report("--manifest", manifest, "--holdout", "--per-video", "--format", "json")
        self.assertEqual(held["tables"]["total"]["auto_in"], 0)
        lines = {row["name"].split(" / ")[1]: row["line"] for row in held["tables"]["videos"]}
        self.assertEqual(lines["late.mp4"], "y=0.35 inside=after margin=0.05")
        self.assertEqual(lines["a.mp4"], "y=0.65 inside=after margin=0.05")

    def test_tuning_on_the_clip_itself_would_change_the_count(self):
        """Validação cruzada deixando um vídeo de fora: a linha afinada no próprio vídeo daria outra contagem"""
        self.shop.video("early.mp4", early_stop())  # só uma linha perto de 0,35 conta esta pessoa
        self.shop.video("late.mp4", walk(0.55, 0.8))  # só uma linha perto de 0,65 conta esta
        manifest = self.shop.manifest(["early.mp4,1,0,x,p", "late.mp4,1,0,x,p"])
        tuned = self.shop.report("--manifest", manifest, "--sweep", "--format", "json")
        self.assertEqual(tuned["tables"]["total"]["auto_in"], 1)
        # de fora, cada vídeo recebe a linha que serve ao outro, e ninguém é contado
        held = self.shop.report("--manifest", manifest, "--holdout", "--per-video", "--format", "json")
        self.assertEqual(held["tables"]["total"]["auto_in"], 0)
        lines = {row["name"].split(" / ")[1]: row["line"] for row in held["tables"]["videos"]}
        self.assertEqual(lines, {"early.mp4": "y=0.65 inside=after margin=0.05", "late.mp4": "y=0.35 inside=after margin=0.05"})

    def test_same_file_in_two_rows_cannot_tune_its_own_line(self):
        """Validação cruzada deixando um vídeo de fora: o mesmo arquivo em duas linhas é recusado, para não afinar a própria linha"""
        self.shop.video("early.mp4", early_stop())
        self.shop.video("late.mp4", walk(0.55, 0.8))
        manifest = self.shop.manifest(["early.mp4,1,0,dia,p", "late.mp4,1,0,dia,p", "early.mp4,1,0,noite,p"])
        code, out, err = self.shop.run("--manifest", manifest, "--holdout")
        self.assertEqual(code, 2)
        self.assertIn("row 4 (early.mp4)", err)
        self.assertEqual(out, "")
        self.assertEqual(self.shop.sources_made, 0)

    def test_single_clip_setup_is_reported_and_left_out(self):
        """Validação cruzada deixando um vídeo de fora: setup com um vídeo só fica de fora, com aviso"""
        data = self.shop.report("--manifest", self.manifest, "--holdout", "--format", "json")
        self.assertTrue(any("no cross-validation possible" in note and "alone" in note for note in data["notes"]))
        self.assertEqual(data["warnings"], [])
        code, out, _ = self.shop.run("--manifest", self.manifest, "--holdout")
        self.assertIn("no cross-validation possible", out)

    def test_holdout_needs_a_setup_with_two_clips(self):
        """Validação cruzada deixando um vídeo de fora: sem setup com dois vídeos, sai com 2"""
        path = self.shop.manifest(["a.mp4,1,0,x,p"])
        code, _, err = self.shop.run("--manifest", path, "--holdout")
        self.assertEqual(code, 2)
        self.assertIn("two or more", err)
        # dois setups de um vídeo cada: também não há o que validar, e nada é detectado antes do erro
        apart = self.shop.manifest(["a.mp4,1,0,x,p", "solo.mp4,1,0,x,alone"])
        code, _, err = self.shop.run("--manifest", apart, "--holdout")
        self.assertEqual(code, 2)
        self.assertIn("two or more", err)
        self.assertEqual((self.shop.detectors_made, self.shop.sources_made), (0, 0))
        self.assertFalse(os.path.exists(os.path.join(self.shop.dir, ".validate-cache")))


class OutputTest(unittest.TestCase):
    def setUp(self):
        self.shop = Workshop(self)
        self.shop.video("a.mp4", boarding())
        self.shop.video("b.mp4", alighting())
        self.manifest = self.shop.manifest(["a.mp4,1,0,x,p", "b.mp4,0,1,y,p"])

    def test_formats_and_output_file(self):
        """Saída para colar"""
        base = ["--manifest", self.manifest, "--model", "m.tflite"]
        _, text, _ = self.shop.run(*base)
        lines = text.splitlines()
        self.assertIn("Detections from the model: m.tflite.", lines)
        header = [index for index, line in enumerate(lines) if line.startswith("Condition")][0]
        self.assertEqual(lines[header - 1], "")
        self.assertTrue(lines[header + 1] and set(lines[header + 1].replace(" ", "")) <= {"-"})

        _, markdown, _ = self.shop.run(*base + ["--format", "markdown"])
        self.assertIn("| Condition |", markdown)
        self.assertIn("|---|---:|", markdown)
        self.assertIn("| TOTAL |", markdown)

        _, csv_text, _ = self.shop.run(*base + ["--format", "csv"])
        rows = list(csv.reader(io.StringIO(csv_text)))
        self.assertEqual(rows[0][0], "Condition")
        self.assertEqual([row[0] for row in rows[1:]], ["x", "y", "TOTAL"])
        self.assertEqual(len({len(row) for row in rows}), 1)

        _, json_text, _ = self.shop.run(*base + ["--format", "json"])
        self.assertEqual(json.loads(json_text)["tables"]["total"]["clips"], 2)

        target = os.path.join(self.shop.dir, "report.md")
        _, shown, _ = self.shop.run(*base + ["--format", "markdown", "--output", target])
        with open(target, encoding="utf-8") as handle:
            self.assertEqual(handle.read(), shown)

    def test_csv_keeps_only_the_tables_on_the_standard_output(self):
        """Saída para colar: no CSV só as tabelas saem na saída padrão; linha, notas e avisos vão para o erro padrão"""
        code, out, err = self.shop.run("--manifest", self.manifest, "--sweep", "--per-video", "--format", "csv")
        self.assertEqual(code, 0)
        self.assertIn("Sweep:", err)
        self.assertIn("WARNING:", err)
        tables = [list(csv.reader(io.StringIO(block))) for block in out.strip().split("\n\n")]
        self.assertEqual([table[0][0] for table in tables], ["Condition", "Clip"])
        self.assertEqual(len(tables[1]), 3)
        self.assertEqual(tables[1][0][-1], "Line")

    def test_output_that_cannot_be_written_exits_with_1(self):
        """Saída para colar: relatório que não dá para gravar sai com 1, e ainda aparece na tela"""
        target = os.path.join(self.shop.dir, "report.txt")
        real_open = io.open

        def full_disk(path, mode="r", *rest, **options):
            if path == target and "w" in mode:
                raise OSError("No space left on device")
            return real_open(path, mode, *rest, **options)

        with mock.patch.object(validate.io, "open", full_disk):
            code, out, err = self.shop.run("--manifest", self.manifest, "--model", "m.tflite", "--output", target)
        self.assertEqual(code, 1)
        self.assertIn("TOTAL", out)
        self.assertIn("could not write", err)

    def test_output_that_is_a_folder_is_refused_before_detection(self):
        """Saída para colar: --output que é uma pasta sai com 2 antes de detectar"""
        code, out, err = self.shop.run("--manifest", self.manifest, "--model", "m.tflite", "--output", self.shop.dir)
        self.assertEqual(code, 2)
        self.assertIn("it is a folder", err)
        self.assertEqual((out, self.shop.sources_made), ("", 0))

    def test_output_file_is_written_before_the_screen(self):
        """Saída para colar: o arquivo é gravado mesmo se quem lê a tela parar de ler"""

        class ClosedPipe(io.StringIO):
            def write(self, text):
                raise BrokenPipeError()

        self.shop.report("--manifest", self.manifest, "--model", "m.tflite", "--format", "json")
        target = os.path.join(self.shop.dir, "report.txt")
        with contextlib.redirect_stdout(ClosedPipe()), self.assertRaises(BrokenPipeError):
            validate.main(["--manifest", self.manifest, "--output", target])
        with open(target, encoding="utf-8") as handle:
            self.assertIn("TOTAL", handle.read())

    def test_bad_arguments_exit_with_2(self):
        """Saída para colar: argumentos inválidos saem com 2"""
        for arguments in (
            ["--format", "xml"], ["--stride", "0"], ["--threshold", "2"], ["--line", "1.5"], ["--margin", "0.6"],
            ["--max-distance", "0"], ["--max-distance", "inf"], ["--max-missed", "-1"], [],
        ):
            code, _, _ = self.shop.run(*(["--manifest", self.manifest] + arguments if arguments else []))
            self.assertEqual(code, 2, arguments)


class StrideTest(unittest.TestCase):
    def test_stride_replays_every_nth_frame(self):
        """Taxa de quadros simulada"""
        shop = Workshop(self)
        shop.video("a.mp4", boarding())
        manifest = shop.manifest(["a.mp4,1,0"])
        full = shop.report("--manifest", manifest, "--model", "m.tflite", "--format", "json")
        self.assertEqual(full["tables"]["total"]["auto_in"], 1)
        # a cada 3 quadros a pessoa anda mais que --max-distance: o rastreador a perde e nada é contado
        shop.default_model = None
        slow = shop.report("--manifest", manifest, "--stride", "3", "--format", "json")
        self.assertEqual(slow["tables"]["total"]["auto_in"], 0)
        self.assertTrue(any("frame rate divided by 3 (recorded at 30.0 frames/s, counted at 10.0)" in line for line in slow["settings"]))
        # com um limite de distância maior, o mesmo vídeo volta a contar
        again = shop.report("--manifest", manifest, "--stride", "3", "--max-distance", "0.3", "--format", "json")
        self.assertEqual(again["tables"]["total"]["auto_in"], 1)
        self.assertEqual(shop.sources_made, 1)

    def test_stride_skips_frames_in_the_replay(self):
        """Taxa de quadros simulada: só os quadros escolhidos chegam ao rastreador"""
        # a pessoa só aparece nos quadros pares; nos ímpares o detector não vê ninguém
        frames = []
        for step in walk(0.2, 0.8, count=5):
            frames += [step, []]
        frames.pop()
        setting = validate.LineSetting(0.5, "y", "after", 0.05)
        # sem tolerância a quadro perdido, quadro a quadro a pessoa vira cinco pessoas e ninguém cruza a linha
        self.assertEqual(validate.count_boxes(frames, setting, 0.2, 0, 1), (0, 0))
        # de dois em dois, a partir do primeiro, só os quadros pares chegam ao rastreador: é uma pessoa só
        self.assertEqual(validate.count_boxes(frames, setting, 0.2, 0, 2), (1, 0))

    def test_stride_names_the_range_of_frame_rates(self):
        """Taxa de quadros simulada: com vídeos de taxas diferentes, o relatório diz a faixa"""
        shop = Workshop(self)
        shop.video("a.mp4", boarding())
        shop.video("b.mp4", boarding())
        manifest = shop.manifest(["a.mp4,1,0", "b.mp4,1,0"])
        rates = iter((30.0, 60.0))
        real_source = shop.source_factory

        def source(path):
            made = real_source(path)
            made.fps = next(rates)
            return made

        shop.source_factory = source
        data = shop.report("--manifest", manifest, "--stride", "2", "--format", "json")
        self.assertTrue(any("recorded at 30.0 to 60.0 frames/s, counted at 15.0 to 30.0" in line for line in data["settings"]))


if __name__ == "__main__":
    unittest.main()
