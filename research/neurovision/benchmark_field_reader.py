"""Synthetic diagnostic only; no operational identifiers or images.
Run with the frozen ONNX artifact path. Nonzero exit on any mismatch.
This measures confirmed crops, not automatic document layout.
"""
import argparse
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from field_reader import FieldReader


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("model")
    args = parser.parse_args()
    reader = FieldReader(args.model)
    fonts = sorted(Path("/usr/share/fonts/truetype/dejavu").glob("*Sans*.ttf"))
    if not fonts:
        raise RuntimeError("Synthetic fonts unavailable")
    rng = random.Random(831907)
    cases = ["001122", "000", "999999999999", "123", "111.222", "000,001"]
    cases += ["".join(rng.choice("0123456789") for _ in range(rng.randint(3, 12)))
              for _ in range(26)]
    # Freeze the font assignment before varying padding: paired comparison.
    paired_fonts = [rng.choice(fonts) for _ in cases]
    failed = False
    for padding in (2, 12):
        exact = 0
        for expected, font_path in zip(cases, paired_fonts):
            font = ImageFont.truetype(str(font_path), 23)
            left, top, right, bottom = font.getbbox(expected)
            w, h = right-left+2*padding, bottom-top+2*padding
            image = Image.new("L", (w+20, h+20), 255)
            ImageDraw.Draw(image).text((10+padding-left, 10+padding-top),
                                      expected, font=font, fill=20)
            try:
                actual = reader.read(np.asarray(image), {"field": (10,10,10+w,10+h)})["field"]
            except ValueError:
                actual = None
            if actual != expected:
                print(f"mismatch padding={padding} font={font_path.name} "
                      f"expected={expected!r} actual={actual!r} "
                      f"crop={w}x{h}", flush=True)
            exact += actual == expected
        print(f"padding={padding}: exact={exact}/{len(cases)}", flush=True)
        failed |= exact != len(cases)
    raise SystemExit(int(failed))


if __name__ == "__main__":
    main()
