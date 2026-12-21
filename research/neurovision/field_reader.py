"""Synthetic research adapter; manual boxes only, never authorizes a session."""
import hashlib
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from layout import crop_confirmed_fields
from train import ALPHABET, HEIGHT, WIDTH, prefix_beam

MODEL_SHA256 = "eee98aad877d9e63cd8e38b4726a108eef741d7b7a967d651c1dbc7e05d00457"


def deslant_candidate(gray):
    """Experimental robust within-component shear; no token decoding or repair."""
    if int(gray.max()) - int(gray.min()) < 24:
        return gray
    _, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    slopes = []
    for i in range(1, count):
        x, y, w, h, area = stats[i]
        if h < 8 or w < 4 or area < 20 or not 0.25 <= w / h <= 1.1:
            continue
        m = cv2.moments((labels[y:y+h, x:x+w] == i).astype(np.uint8))
        if m["mu02"] > 0:
            slopes.append(m["mu11"] / m["mu02"])
    if len(slopes) < 4:
        return gray
    slope = float(np.median(slopes))
    if not 0.12 <= abs(slope) <= 0.40:
        return gray
    # A true shared shear should be supported by most glyphs. Intrinsic
    # digit asymmetry alone is not evidence of a slanted line.
    support = sum(np.sign(s) == np.sign(slope) and abs(s) >= 0.08 for s in slopes)
    if support / len(slopes) < 0.75:
        return gray
    h, w = gray.shape
    pad = int(np.ceil(abs(slope) * h / 2)) + 2
    matrix = np.array([[1, -slope, pad + slope * (h-1)/2],
                       [0, 1, 0]], dtype=np.float32)
    return cv2.warpAffine(gray, matrix, (w+2*pad, h),
                          flags=cv2.INTER_LINEAR, borderValue=255)


def prepare_crop(gray, *, allow_upscale=False):
    """Aspect-preserving candidate normalization; no digit segmentation."""
    if not isinstance(gray, np.ndarray) or gray.dtype != np.uint8 or gray.ndim != 2 or not gray.size:
        raise ValueError("Expected nonempty grayscale crop")
    gray = deslant_candidate(gray)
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
    # Match training glyph scale more closely: never enlarge an already
    # fitting crop. Preserve native antialiasing and digit topology.
    scale = min(24 / h, (WIDTH - 8) / w)
    if not allow_upscale:
        scale = min(1.0, scale)
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    if nh < 8:
        raise ValueError("Crop too wide for recognizer; review required")
    # Experiment: preserve stroke edges during enlargement using cubic interpolation.
    # Native and downscaled paths remain unchanged; scale agreement is still mandatory.
    interpolation = (cv2.INTER_AREA if scale < 1 else
                     cv2.INTER_CUBIC if scale > 1 else cv2.INTER_LINEAR)
    resized = cv2.resize(gray, (nw, nh), interpolation=interpolation)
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
            def infer(candidate):
                logits = self.session.run(["log_probs"], {"image": candidate})[0]
                if logits.shape != (WIDTH // 4, 1, len(ALPHABET) + 1) or not np.isfinite(logits).all():
                    raise ValueError("Unexpected recognizer output")
                return logits[:, 0, :]

            primary = infer(tensor)
            alternate = prepare_crop(crop, allow_upscale=True)
            if np.array_equal(tensor, alternate):
                decoded = prefix_beam(primary)
            else:
                # Experimental sequence-level agreement only. CTC frames
                # are not aligned across scales; do not average frame logits.
                first = prefix_beam(primary)
                second = prefix_beam(infer(alternate))
                if tuple(first) != tuple(second):
                    raise ValueError("Scale disagreement; review required")
                decoded = first
            results[name] = "".join(ALPHABET[n - 1] for n in decoded)
        return results
