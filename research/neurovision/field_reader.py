"""Synthetic research adapter; manual boxes only, never authorizes a session."""
import hashlib
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from layout import crop_confirmed_fields
from train import ALPHABET, HEIGHT, WIDTH, prefix_beam

MODEL_SHA256 = "eee98aad877d9e63cd8e38b4726a108eef741d7b7a967d651c1dbc7e05d00457"


def prepare_crop(gray):
    """Aspect-preserving candidate normalization; no digit segmentation."""
    if not isinstance(gray, np.ndarray) or gray.dtype != np.uint8 or gray.ndim != 2 or not gray.size:
        raise ValueError("Expected nonempty grayscale crop")
    # Experimental foreground extent: use threshold only to locate ink,
    # retain original grayscale pixels and a small antialiasing margin.
    # Uniform/low-contrast fields remain untouched, not certified blank.
    if int(gray.max()) - int(gray.min()) >= 24:
        threshold, _ = cv2.threshold(gray, 0, 255,
                                     cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
        mask = (gray <= threshold).astype(np.uint8)
        x, y, bw, bh = cv2.boundingRect(mask)
        if bw and bh:
            margin = 2
            gray = gray[max(0, y-margin):min(gray.shape[0], y+bh+margin),
                        max(0, x-margin):min(gray.shape[1], x+bw+margin)]
    h, w = gray.shape
    scale = min(24 / h, (WIDTH - 8) / w)
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    if nh < 8:
        raise ValueError("Crop too wide for recognizer; review required")
    resized = cv2.resize(gray, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    canvas = np.full((HEIGHT, WIDTH), 255, dtype=np.uint8)
    canvas[4:4 + nh, 4:4 + nw] = resized
    return canvas.astype(np.float32)[None, None] / 255.0


class FieldReader:
    def __init__(self, model_path):
        model = Path(model_path).read_bytes()
        if hashlib.sha256(model).hexdigest() != MODEL_SHA256:
            raise ValueError("Unexpected model digest")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        self.session = ort.InferenceSession(model, sess_options=opts,
                                            providers=["CPUExecutionProvider"])

    def read(self, gray, confirmed_boxes):
        """Return raw strings only, including leading zeros and empty outputs.

        Empty output is not proof of a blank group. No arithmetic repair,
        confidence claim or automatic authorization is performed.
        """
        results = {}
        for name, crop in crop_confirmed_fields(gray, confirmed_boxes).items():
            tensor = prepare_crop(crop)
            logits = self.session.run(["log_probs"], {"image": tensor})[0]
            if logits.shape != (WIDTH // 4, 1, len(ALPHABET) + 1) or not np.isfinite(logits).all():
                raise ValueError("Unexpected recognizer output")
            results[name] = "".join(ALPHABET[n - 1] for n in prefix_beam(logits[:, 0, :]))
        return results
