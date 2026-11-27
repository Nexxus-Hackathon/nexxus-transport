"""Detector de pessoas: roda um modelo TensorFlow Lite de detecção (SSD MobileNet treinado no COCO) em cada quadro.

Na Coral, usa o acelerador Edge TPU quando o modelo foi compilado para ele (arquivo terminado em `_edgetpu.tflite`).
Em qualquer outro computador, roda o mesmo tipo de modelo no processador.
"""
from __future__ import annotations

import logging
from typing import List, Tuple

from .tracker import Box

log = logging.getLogger("counter.detector")

# No COCO, a classe 0 é "person".
PERSON_CLASS = 0
EDGETPU_LIBRARY = "libedgetpu.so.1"


def _interpreter_module():
    """O primeiro ambiente de TensorFlow Lite instalado: o da Coral, o LiteRT ou o TensorFlow inteiro."""
    try:
        from tflite_runtime import interpreter as module  # type: ignore

        return module, "tflite_runtime"
    except ImportError:
        pass
    try:
        from ai_edge_litert import interpreter as module  # type: ignore

        return module, "ai_edge_litert"
    except ImportError:
        pass
    try:
        from tensorflow import lite as module  # type: ignore

        return module, "tensorflow"
    except ImportError:
        raise ImportError(
            "No TensorFlow Lite runtime found. On the Coral it is already installed (tflite_runtime); "
            "elsewhere, install ai-edge-litert (see edge/README.md)."
        )


class PersonDetector(object):
    """Devolve as caixas das pessoas em um quadro, de 0 a 1 na imagem."""

    def __init__(self, model_path: str, threshold: float = 0.5, edgetpu: str = "auto") -> None:
        module, runtime = _interpreter_module()
        want_edgetpu = edgetpu == "on" or (edgetpu == "auto" and model_path.endswith("_edgetpu.tflite"))
        self.accelerated = False
        interpreter = None
        if want_edgetpu:
            try:
                interpreter = module.Interpreter(model_path=model_path, experimental_delegates=[module.load_delegate(EDGETPU_LIBRARY)])
                self.accelerated = True
            except (ValueError, OSError, AttributeError) as error:
                if edgetpu == "on":
                    raise
                log.warning("Edge TPU not available (%s). Running on the CPU.", error)
        if interpreter is None:
            interpreter = module.Interpreter(model_path=model_path)
        interpreter.allocate_tensors()

        self.threshold = threshold
        self.runtime = runtime
        self._interpreter = interpreter
        self._input = interpreter.get_input_details()[0]
        self._outputs = interpreter.get_output_details()
        _, self.height, self.width, _ = self._input["shape"]
        self._floating = "float" in str(self._input["dtype"])
        # Os modelos de detecção saem em duas ordens de saída. Na mais comum, a quarta saída é a quantidade (um
        # número só) e a ordem é caixas, classes, notas, quantidade; na outra, notas, caixas, quantidade, classes.
        fourth_is_count = int(self._size(self._outputs[3]["shape"])) == 1
        self._order = (0, 1, 2) if fourth_is_count else (1, 3, 0)

    @staticmethod
    def _size(shape) -> int:
        size = 1
        for dimension in shape:
            size *= int(dimension)
        return size

    @property
    def input_size(self) -> Tuple[int, int]:
        """Largura e altura que o modelo espera."""
        return int(self.width), int(self.height)

    def detect(self, frame) -> List[Box]:
        """`frame` é uma imagem do OpenCV (BGR). Devolve as caixas (x1, y1, x2, y2) das pessoas, de 0 a 1."""
        import cv2  # só aqui, para o resto do contador rodar sem OpenCV
        import numpy

        image = cv2.cvtColor(cv2.resize(frame, self.input_size), cv2.COLOR_BGR2RGB)
        tensor = numpy.expand_dims(image, axis=0)
        if self._floating:
            tensor = (tensor.astype(numpy.float32) - 127.5) / 127.5
        self._interpreter.set_tensor(self._input["index"], tensor)
        self._interpreter.invoke()

        boxes_at, classes_at, scores_at = self._order
        boxes = self._interpreter.get_tensor(self._outputs[boxes_at]["index"])[0]
        classes = self._interpreter.get_tensor(self._outputs[classes_at]["index"])[0]
        scores = self._interpreter.get_tensor(self._outputs[scores_at]["index"])[0]

        people = []  # type: List[Box]
        for box, class_id, score in zip(boxes, classes, scores):
            if int(class_id) != PERSON_CLASS or float(score) < self.threshold:
                continue
            ymin, xmin, ymax, xmax = (min(1.0, max(0.0, float(value))) for value in box)
            if xmax > xmin and ymax > ymin:
                people.append((xmin, ymin, xmax, ymax))
        return people
