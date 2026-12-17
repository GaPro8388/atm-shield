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
        # Synthetic-only supervised warmup: one glyph per 16px cell.
        image = Image.new("L", (WIDTH, HEIGHT), 255)
        draw = ImageDraw.Draw(image)
        font = ImageFont.truetype(rng.choice(fonts), 19)
        labels = torch.zeros(WIDTH // 4, dtype=torch.long)
        for i, c in enumerate(text):
            x = 16 * i + 4
            draw.text((x, 2), c, font=font, fill=0)
            labels[4*i+1:4*i+3] = ALPHABET.index(c)+1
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
            nn.MaxPool2d(2), nn.Conv2d(32, 64, 3, padding=1), nn.ReLU())
        self.head = nn.Linear(64 * 8, len(ALPHABET) + 1)
        # Start with a lower blank prior to resist early all-blank collapse.
        with torch.no_grad():
            self.head.bias[0] = -2.0
    def forward(self, x):
        x = self.features(x).permute(0, 3, 1, 2).flatten(2)
        return self.head(x).log_softmax(-1).transpose(0, 1)

def decode(logits):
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

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--steps", type=int, default=300)
    p.add_argument("--output", default="neurovision.onnx")
    args = p.parse_args()
    torch.manual_seed(42)
    torch.set_num_threads(2)
    fonts = sorted(str(p) for p in Path("/usr/share/fonts/truetype/dejavu").glob("*.ttf") if "Sans" in p.name)
    if not fonts:
        raise RuntimeError("DejaVu fonts required")
    train, test = random.Random(42), random.Random(20261217)
    model = Reader()
    opt = torch.optim.Adam(model.parameters(), lr=.001)
    loss_fn = nn.CTCLoss(blank=0)
    # Direct glyph supervision prevents the CTC blank-only attractor.
    # The independent evaluation generator remains unchanged.
    for step in range(300):
        pairs = [sample(train, fonts, aligned=True) for _ in range(32)]
        x = torch.stack([a for a,b in pairs])
        y = torch.stack([b for a,b in pairs]).transpose(0, 1)
        logits = model(x)
        loss = nn.functional.nll_loss(logits.flatten(0,1), y.reshape(-1))
        opt.zero_grad()
        loss.backward()
        opt.step()
        if step % 100 == 0:
            print(f"aligned warmup {step}: {loss.item():.4f}", flush=True)
    for step in range(args.steps):
        max_digits = 5 if step < args.steps // 4 else 12
        pairs = [sample(train, fonts, max_digits) for _ in range(32)]
        x = torch.stack([a for a,b in pairs])
        targets = torch.tensor([ALPHABET.index(c)+1 for a,b in pairs for c in b])
        lengths = torch.tensor([len(b) for a,b in pairs])
        logits = model(x)
        loss = loss_fn(logits, targets, torch.full((32,), logits.shape[0]), lengths)
        opt.zero_grad()
        loss.backward()
        opt.step()
        if step % 50 == 0:
            blank_rate = (logits.argmax(-1) == 0).float().mean().item()
            print(step, float(loss.detach()), f"blank_rate={blank_rate:.3f}", flush=True)
    model.eval()
    pairs = [sample(test, fonts) for _ in range(128)]
    with torch.no_grad():
        predicted = decode(model(torch.stack([a for a,b in pairs])))
    exact = sum(a == b for a, (_,b) in zip(predicted,pairs))
    print(f"held-out synthetic sequence exact: {exact}/128")
    torch.onnx.export(model, torch.zeros(1,1,HEIGHT,WIDTH), args.output,
        input_names=["image"], output_names=["log_probs"], opset_version=17, dynamo=False)
    # Export is experimental; this metric is not a document acceptance gate.

if __name__ == "__main__":
    main()
