# NeuroVision V4 – P0
Synthetic research only. No bank forms, real ATM IDs, amounts, customer or staff data in this repository.

- Recognition: compare against prior 52/128 independent exact-sequence baseline, including repeated digits, variable lengths and leading zeros.
- Vision: isolate handwritten and printed fields without relying on OCR-recognized word boxes; test six groups including blanks, faint ink, phone perspective and blur.
- QA: unchanged independent seed first; add separate unseen font/handwriting-like tests and full document exact rows + independent totals before any browser integration. No relaxed gates; no inferred IDs from totals.
- Browser: WASM/ONNX CPU, same-origin, mobile memory bounds; no uploads or paid API. Confirm actual inference and fail-closed review.
- Release: branch-only until full synthetic browser CI green; physical iPhone acceptance using authorized or non-sensitive representative images remains mandatory. No claim of production readiness from sequence scores.

The first experiment in this revision varies supervised glyph alignment using font advances, lengthens CTC training and records per-length, repeated-digit and leading-zero metrics. Keep unsuccessful models off production.
