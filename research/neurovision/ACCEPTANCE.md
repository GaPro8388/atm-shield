# NeuroVision V4 – P0
Synthetic research only. No bank forms, real ATM IDs, amounts, customer or staff data in this repository.

- Recognition: compare against prior 52/128 independent exact-sequence baseline, including repeated digits, variable lengths and leading zeros.
- Vision: isolate handwritten and printed fields without relying on OCR-recognized word boxes; test six groups including blanks, faint ink, phone perspective and blur.
- QA: unchanged independent seed first; add separate unseen font/handwriting-like tests and full document exact rows + independent totals before any browser integration. No relaxed gates; no inferred IDs from totals.
- Browser: WASM/ONNX CPU, same-origin, mobile memory bounds; no uploads or paid API. Confirm actual inference and fail-closed review.
- Release: branch-only until full synthetic browser CI green; physical iPhone acceptance using authorized or non-sensitive representative images remains mandatory. No claim of production readiness from sequence scores.

The first experiment in this revision varies supervised glyph alignment using font advances, lengthens CTC training and records per-length, repeated-digit and leading-zero metrics. Keep unsuccessful models off production.

## ROI clarified by project owner
Restrict extraction to the body starting at the first group heading and ending after the printed grand count and grand monetary total. Exclude headers, names, signatures, operational notes and unrelated footer fields. Group rows may be blank; use the printed headings and horizontal separators as layout evidence, not recognized numeric tokens. Read separately the group unit amount, count, subtotal and ATM code strip; then the two independent printed grand totals. Amount-in-words may be a cross-check only. No fixed code length, preset amounts, forced number of groups, or inference of missing machine IDs from arithmetic. Auto-suggest crop only when anchors are reliable; allow manual four-corner/ROI correction when uncertain. Pixel-based separator candidates are research proposals only, not authorization or a complete detector. Validate on unseen synthetic documents before a mobile implementation. All source images and operational values stay outside this repository.
