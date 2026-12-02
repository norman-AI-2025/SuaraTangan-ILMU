# V3 recognition investigation

## Verified locally

The supplied notebook and original model archive are available locally. Inspection and
execution established the following, without retraining or changing exports:

| Area | Verified training/inference contract |
| --- | --- |
| Source | Notebook cell 8 builds the `features_tasks_v2` caches consumed by V3 cell 26 |
| Detectors | MediaPipe 0.10.35, matching the notebook pin; IMAGE mode, two hands, one pose, one face, original constructor defaults |
| Pixels | BGR decoded/captured pixels converted to RGB; no inference resize, drawing, mirroring or augmentation |
| Sampling | Up to 64 unique `round(linspace(0, total-1))` frame indices; failed video reads skipped |
| Resampling | Successfully extracted feature rows selected by rounded linspace to 64; nearest-row repetition, no interpolation |
| Handedness | Highest-scoring detected category per Left/Right; original category assignments preserved |
| Normalization | Pose shoulder midpoint; shoulder XY distance floored at 0.05. Without pose: center `[0.5,0.5,0]`, scale 1 |
| Missing groups | All-zero coordinates for absent groups; three presence flags for left/right/pose; face presence inferred by exported features |
| Base order | Left hand 0:63, right 63:126, pose 0–24 at 126:201, 13 selected face points at 201:240, flags 240:243 |
| Geometry order | Original 243 base, two wrist-relative blocks, face flag, velocity; left bone/angle then right bone/angle blocks; eight distances; acceleration = 998 features |
| Models | `member_1` has the original two attention blocks: Transformer Geometry. `member_2` has dilations 1/2/4/8: TCN Geometry |
| Ensemble | Unchanged 50-class softmax distributions averaged arithmetically; threshold 0.5; no calibration, confidence boosting or forced label |

The notebook parity test passes bit-identical fixture comparisons across short, 64-frame,
and long clips, missing groups, competing handedness assignments, shoulder-scale floor,
skipped video reads, RAM-frame extraction and diagnostic instrumentation. It also compares
all MediaPipe constructor option objects against cell 8, and checks that the exported
feature functions are AST-identical to cell 28.

All four model binaries, three Tasks assets, labels, feature implementation and inference
configuration were compared against `SuaraTangan_V3_Models.zip`: **all ten files match
byte-for-byte**. The real models load with `(64,998)` inputs and 50 outputs. Numerical
checks verify each member distribution and the exact mean probabilities.

A real Mac camera smoke test delivered **1920×1080** frames through AVFoundation. In that
short unattended capture, pose/face were detected and hands were absent (52.5% absent-group
landmarks). The clip was rejected **before classification**, with one extraction failure
and no invented sign prediction. This tests camera/extraction failure handling, not signing
accuracy. Raw webcam frames were not saved.

## Confirmed behavioral problems addressed

1. The prior sequence recorder used 0.8-second stillness/0.4-second absence heuristics and
   an independent 10-second last-motion timer. Those settings did not implement the requested
   shared 2-second boundary/5-second completion behavior. Missing detections could also be
   treated as word endings. The new recorder uses a shared reliable inactivity accumulator,
   tracking warnings, finger-aware body-relative motion and elapsed-time smoothing.
2. The prior word-only display could report a word even when a fixed sentence had the
   highest probability among all 50 outputs. Its probabilities were not inflated, but the
   restriction could hide the true winner. The tester now displays the unrestricted winner;
   fixed sentences cannot silently enter word composition. Reports retain the hypothetical
   word-filtered alternatives for comparison.
3. Sequence proposals previously could not be corrected individually. They now support
   explicit correction, removal, reordering and regeneration. Raw predictions and measured
   accuracy remain separate from those edits. Flagged words require review before meaning
   confirmation; failed clips are never silently omitted.

These findings establish implementation mismatches and make them observable. They do not
prove which issue explains an individual sign error without a labelled capture.

## Remaining recognition hypotheses and how to distinguish them

| Hypothesis | Evidence to collect with the implemented tools |
| --- | --- |
| Wrong segment boundary / multi-word input | Compare controlled `--single` trials with per-word sequence results for the same signer/classes; inspect timestamped boundaries and segment lengths |
| Preview detection differs from extraction | Compare LIVE PREVIEW indicators to FULL-RES CLIP rates; inference samples original pixels with separate detectors |
| Temporal undersampling or irregular camera timing | Inspect captured frame count, effective FPS, min/median/max frame intervals, sampled indices and number of unique samples after resampling |
| Hand occlusion/assignment instability | Inspect per-side detection rates, presence transitions, raw hand counts and handedness scores; do not swap Left/Right speculatively |
| Shoulder normalization instability | Inspect pose absence/fallback frames, shoulder distance/floor counts, visibility and out-of-frame coordinates |
| Mirroring/domain difference | Compare baseline with the separate mirrored-source-pixel ablation on labelled originals; display mirroring alone has no inference effect |
| Member disagreement | Inspect each Transformer/TCN top three and the raw ensemble; score each by expected class |
| Glossary mapping or signer/capture-domain differences | Confirm expected zero-based numeric labels against originals, then compare supported per-class Kaggle/live trials |

No labelled original Kaggle test set or original saved feature caches were identified in
the workspace/model archive. Unlabelled videos are insufficient to establish recognition
accuracy or expected meanings. The evaluator accepts these datasets locally when available;
no downloads are attempted. Consequently:

- Original Kaggle test accuracy versus live signing accuracy is **not yet measured**.
- Golden saved-cache parity and pixel/codec behavior on original dataset videos remain
  **unverified**; fixture/source parity is narrower evidence.
- A live four-word BIM performance has not been linguistically validated. The four-word
  state-machine scenario and sentence template are tested deterministically; review tests
  use actual model outputs on diagnostic tensors, never simulated recognition predictions.
- Static holds and pauses are inherently ambiguous to motion heuristics. A still visible
  initial handshape may be a sign or idle posture. Raising `--word-pause` and preserving a
  longer `--trailing-seconds` tail can help investigate long holds without altering model
  preprocessing. Hands outside the frame cannot establish five seconds of reliable stillness.

The next useful evidence is repeated labelled isolated and sequential live trials for the
same classes, paired with original test videos/caches. Measure boundaries, tracking quality
and member disagreement before considering further training. This implementation makes no
claim that retraining is necessary or that recognition accuracy has already improved.
