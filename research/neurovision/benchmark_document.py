"""Synthetic document diagnostic, not an automatic layout acceptance test.

Run: python benchmark_document.py /path/to/frozen.onnx
No real forms or values. Labels are generated independently of recognition.
"""
import argparse
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from field_reader import FieldReader
from layout import divider_candidates


def document(seed, counts, font_path):
    rng = random.Random(seed)
    width, row_h = 1100, 105
    height = (len(counts) + 1) * row_h + 20
    image = Image.new("L", (width, height), 255)
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(str(font_path), 23)
    label_font = ImageFont.truetype(str(font_path), 15)
    boxes, expected, pairs, blanks = {}, {}, [], []
    used = set()
    total = 0

    def field(name, value, x, y, w):
        boxes[name] = (x, y, x+w, y+34)
        expected[name] = value
        if value:
            draw.text((x+4, y+3), value, font=font, fill=20)

    for i, count in enumerate(counts):
        y = i * row_h + 10
        draw.line((10,y,width-10,y), fill=35, width=2)
        draw.text((20,y+4), "UNIT / COUNT / SUBTOTAL", font=label_font, fill=40)
        amount = rng.randint(11, 97)*1000
        total += amount*count
        for key, value, x in (("unit",amount,20),("count",count,300),("subtotal",amount*count,480)):
            field(f"{i}:{key}", str(value) if count else "", x, y+23, 180)
        if not count:
            blanks.extend(f"{i}:{key}" for key in ("unit","count","subtotal"))
        for j in range(count):
            while True:
                code = "0" + "".join(rng.choice("0011223399") for _ in range(rng.randint(2,8)))
                if code not in used:
                    used.add(code)
                    break
            key = f"{i}:code:{j}"
            field(key,code,20+j*210,y+62,200)
            pairs.append((key,f"{i}:unit",code,str(amount)))
        if not count:
            key = f"{i}:empty_strip"
            field(key,"",20,y+62,200)
            blanks.append(key)
    y = len(counts)*row_h+10
    draw.line((10,y,width-10,y),fill=35,width=2)
    draw.text((20,y+8),"GRAND COUNT",font=label_font,fill=40)
    draw.text((20,y+50),"GRAND AMOUNT",font=label_font,fill=40)
    field("grand_count",str(sum(counts)),300,y+3,250)
    field("grand_amount",str(total),300,y+45,250)
    return np.asarray(image), boxes, expected, pairs, blanks


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("model")
    args = parser.parse_args()
    reader = FieldReader(args.model)
    fonts = sorted(Path("/usr/share/fonts/truetype/liberation2").glob("*Sans*.ttf"))
    if not fonts:
        raise RuntimeError("Independent synthetic font family unavailable")
    failed = False
    for seed, counts in ((941071,(2,0,3,1,0,4)),(941073,(0,4,1,2,3)),(941079,(3,1,0,2,1,0,3))):
        gray, boxes, expected, pairs, blanks = document(seed,counts,fonts[seed % len(fonts)])
        actual = {}
        for key, box in boxes.items():
            try:
                actual.update(reader.read(gray,{key:box}))
            except ValueError as exc:
                actual[key] = None
                print(f"synthetic_rejection seed={seed} field={key} reason={exc}", flush=True)
        exact = sum(actual[k] == v for k,v in expected.items())
        paired = sum(actual[a] == c and actual[b] == d for a,b,c,d in pairs)
        empty = sum(actual[k] == "" for k in blanks)
        totals = sum(actual[k] == expected[k] for k in ("grand_count","grand_amount"))
        candidates = divider_candidates(gray)
        print(f"seed={seed} oracle_fields={exact}/{len(expected)} pairs={paired}/{len(pairs)} blank_outputs={empty}/{len(blanks)} independent_totals={totals}/2 separator_candidates={len(candidates)}",flush=True)
        # Synthetic-only diagnostics: preserve all labels and exact-match gates.
        for key, target in expected.items():
            if actual[key] != target:
                print(f"synthetic_mismatch seed={seed} field={key} font={fonts[seed % len(fonts)].name} expected={target!r} actual={actual[key]!r}", flush=True)
        failed |= exact != len(expected)
    print("Manual oracle boxes only; blank output is not proof of empty group; automatic layout gate NOT evaluated.",flush=True)
    raise SystemExit(int(failed))


if __name__ == "__main__":
    main()
