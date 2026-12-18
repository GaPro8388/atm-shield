"""Synthetic-only CPU experiment. No operational images or identifiers."""
import argparse
import random
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import torch
from torch import nn

ALPHABET = "0123456789.,"
WIDTH, HEIGHT = 256, 32

def sample(rng, fonts, max_digits=12, aligned=False):
    text = "".join(rng.choice(ALPHABET[:10]) for _ in range(rng.randint(3, max_digits)))
    if rng.random() < .3 and len(text) > 3:
        text = text[:-3] + rng.choice(".,") + text[-3:]
    if aligned:
        # Warmup on variable-width glyph positions, not a fixed 16px grid.
        # Use actual font advances and a single central frame per character,
        # with blank frames separating identical adjacent digits.
        image = Image.new("L", (WIDTH, HEIGHT), rng.randint(220,255))
        draw = ImageDraw.Draw(image)
        font = ImageFont.truetype(rng.choice(fonts), rng.randint(17,25))
        labels = torch.zeros(WIDTH // 4, dtype=torch.long)
        start_x, y = rng.randint(2,8), rng.randint(0,2)
        draw.text((start_x,y), text, font=font, fill=rng.randint(0,45))
        previous = -2
        for i,c in enumerate(text):
            left = start_x + font.getlength(text[:i])
            right = start_x + font.getlength(text[:i+1])
            center = max(previous+2, int((left+right)/8))
            if center >= WIDTH//4:
                raise RuntimeError("Synthetic glyph outside training canvas")
            labels[center] = ALPHABET.index(c)+1
            previous = center
        image = image.filter(ImageFilter.GaussianBlur(rng.uniform(0,.6)))
        return torch.from_numpy(np.asarray(image, dtype=np.float32).copy()[None] / 255), labels
    image = Image.new("L", (WIDTH, HEIGHT), rng.randint(200, 255))
    font = ImageFont.truetype(rng.choice(fonts), rng.randint(17, 25))
    ImageDraw.Draw(image).text((rng.randint(2, 8), 0), text, font=font, fill=rng.randint(0, 60))
    image = image.rotate(rng.uniform(-2, 2), fillcolor=235)
    image = image.filter(ImageFilter.GaussianBlur(rng.uniform(0, .8)))
    return torch.from_numpy(np.asarray(image, dtype=np.float32).copy()[None] / 255), text

class Reader(nn.Module):
    def __init__(self):
        super().__init__()
        self.features = nn.Sequential(nn.Conv2d(1, 16, 3, padding=1), nn.ReLU(),
            nn.MaxPool2d(2), nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(),
            nn.AvgPool2d(2), nn.Conv2d(32, 64, 3, padding=1), nn.ReLU(),
            nn.Conv2d(64, 64, 3, padding=1), nn.ReLU())
        # Local horizontal context; preserve all 64 CTC frames.
        self.context = nn.Conv1d(64 * 8, 64 * 8, 3, padding=1, groups=64 * 8)
        nn.init.zeros_(self.context.weight)
        nn.init.zeros_(self.context.bias)
        self.head = nn.Linear(64 * 8, len(ALPHABET) + 1)
        # Start with a lower blank prior to resist early all-blank collapse.
        with torch.no_grad():
            self.head.bias[0] = -2.0
    def forward(self, x):
        x = self.features(x).permute(0, 3, 1, 2).flatten(2)
        x = x + self.context(x.transpose(1, 2)).transpose(1, 2)
        return self.head(x).log_softmax(-1).transpose(0, 1)

def decode_greedy(logits):
    result = []
    for row in logits.argmax(-1).transpose(0, 1).tolist():
        prev = 0
        out = ""
        for n in row:
            if n and n != prev:
                out += ALPHABET[n-1]
            prev = n
        result.append(out)
    return result


def prefix_beam(frames, width=16):
    """CTC prefix mass in log space, without dictionary or amount constraints."""
    neg = float("-inf")
    beams = {(): (0.0, neg)}
    for frame in frames:
        candidates = {}
        def add(prefix, index, value):
            old = candidates.setdefault(prefix, [neg, neg])
            old[index] = float(np.logaddexp(old[index], value))
        for prefix, (blank, nonblank) in beams.items():
            total = float(np.logaddexp(blank, nonblank))
            add(prefix, 0, total + frame[0])
            for label in range(1, len(frame)):
                if prefix and prefix[-1] == label:
                    add(prefix, 1, nonblank + frame[label])
                    add(prefix + (label,), 1, blank + frame[label])
                else:
                    add(prefix + (label,), 1, total + frame[label])
        beams = dict(sorted(candidates.items(),
                            key=lambda item: -np.logaddexp(*item[1]))[:width])
    return max(beams, key=lambda p: np.logaddexp(*beams[p]))

def decode(logits):
    frames = logits.detach().cpu().numpy().transpose(1, 0, 2)
    return ["".join(ALPHABET[n-1] for n in prefix_beam(row)) for row in frames]

def check_decoder():
    # Exhaustive alignment oracle on a tiny alphabet, independent of beam logic.
    from itertools import product
    for probs in (
        [[.6,.4,0],[.6,.4,0]],
        [[.01,.98,.01],[.98,.01,.01],[.01,.98,.01]],
        [[.01,.98,.01],[.01,.98,.01],[.01,.01,.98]],
    ):
        probs = np.asarray(probs)
        masses = {}
        for path in product(range(3), repeat=len(probs)):
            prefix = tuple(n for i,n in enumerate(path)
                           if n and (i == 0 or n != path[i-1]))
            masses[prefix] = masses.get(prefix, 0) + np.prod(
                [probs[i,n] for i,n in enumerate(path)])
        with np.errstate(divide="ignore"):
            actual = prefix_beam(np.log(probs), width=64)
        assert actual == max(masses, key=masses.get), (actual, masses)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--steps", type=int, default=1200)
    p.add_argument("--warmup", type=int, default=600)
    p.add_argument("--output", default="neurovision.onnx")
    args = p.parse_args()
    check_decoder()
    torch.manual_seed(42)
    torch.set_num_threads(2)
    fonts = sorted(str(p) for p in Path("/usr/share/fonts/truetype/dejavu").glob("*.ttf") if "Sans" in p.name)
    if not fonts:
        raise RuntimeError("DejaVu fonts required")
    # Experiment: diversify training fonts only; preserve both evaluation generators.
    extra_fonts = sorted(str(p) for p in Path("/usr/share/fonts/truetype/liberation2").glob("*.ttf"))
    if not extra_fonts:
        extra_fonts = sorted(str(p) for p in Path("/usr/share/fonts/truetype/liberation").glob("*.ttf"))
    if not extra_fonts:
        raise RuntimeError("Liberation training fonts required for this experiment")
    # Preserve the legacy font distribution while testing a small auxiliary font mixture.
    train_fonts = fonts * 4 + extra_fonts
    print(f"Training fonts: {len(train_fonts)}; legacy evaluation fonts: {len(fonts)}", flush=True)
    train, test = random.Random(42), random.Random(20261217)
    model = Reader()
    opt = torch.optim.Adam(model.parameters(), lr=.001)
    loss_fn = nn.CTCLoss(blank=0)
    # Direct glyph supervision prevents the CTC blank-only attractor.
    # The independent evaluation generator remains unchanged.
    for step in range(args.warmup):
        pairs = [sample(train, train_fonts, aligned=True) for _ in range(32)]
        x = torch.stack([a for a,b in pairs])
        y = torch.stack([b for a,b in pairs]).transpose(0, 1)
        logits = model(x)
        weights = torch.ones(len(ALPHABET)+1)
        weights[0] = .3
        loss = nn.functional.nll_loss(logits.flatten(0,1), y.reshape(-1), weight=weights)
        opt.zero_grad()
        loss.backward()
        opt.step()
        if step % 100 == 0:
            print(f"aligned warmup {step}: {loss.item():.4f}", flush=True)
    for step in range(args.steps):
        max_digits = 5 if step < args.steps // 5 else 8 if step < args.steps // 3 else 12
        pairs = [sample(train, train_fonts, max_digits) for _ in range(32)]
        x = torch.stack([a for a,b in pairs])
        targets = torch.tensor([ALPHABET.index(c)+1 for a,b in pairs for c in b])
        lengths = torch.tensor([len(b) for a,b in pairs])
        logits = model(x)
        loss = loss_fn(logits, targets, torch.full((32,), logits.shape[0]), lengths)
        # Avoid late oscillation while preserving the CTC exact-sequence objective.
        if step == args.steps * 3 // 4:
            for group in opt.param_groups:
                group['lr'] = .0003
        opt.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
        opt.step()
        if step % 50 == 0:
            blank_rate = (logits.argmax(-1) == 0).float().mean().item()
            print(step, float(loss.detach()), f"blank_rate={blank_rate:.3f}", flush=True)
    model.eval()
    pairs = [sample(test, fonts) for _ in range(128)]
    with torch.no_grad():
        held_logits = model(torch.stack([a for a,b in pairs]))
        predicted = decode(held_logits)
        greedy = decode_greedy(held_logits)
    print(f'held-out greedy exact: {sum(a == b for a, (_,b) in zip(greedy,pairs))}/128', flush=True)
    exact = sum(a == b for a, (_,b) in zip(predicted,pairs))
    print(f"held-out synthetic sequence exact: {exact}/128", flush=True)
    torch.onnx.export(model, torch.zeros(1,1,HEIGHT,WIDTH), args.output,
        input_names=["image"], output_names=["log_probs"], opset_version=17, dynamo=False)
    # Export is experimental; this metric is not a document acceptance gate.

if __name__ == "__main__":
    main()
