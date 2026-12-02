# Standalone Suara Tangan V3 tester

```sh
ml/.venv/bin/python ml/webcam_test.py --camera 0
```

Use the Mac webcam's current camera index; Continuity Camera can change the ordering.
The tester runs offline. Model weights and original V3 preprocessing are unchanged.
Frames are kept only in temporary RAM. There is no frontend or backend connection.

## Next word: capture individual words, then Make sentence

1. Click **Next word** or N. The tester waits for you to begin signing; idle hands do not
   start a prediction. Raise/move your hands when presenting an initially static sign.
2. Sign one word, then keep your hands still **or lower them out of view for 2 seconds**.
3. Review the displayed Malay/English translation, confidence and top three alternatives.
   Keys 1/2/3 select an alternative. The result stays on screen.
4. Click **Accept word** / A to add the selected word to the accepted word buffer.
5. Click **Next word** to capture another word. Existing accepted words stay in order.
6. Click **Make sentence** / G when ready. It uses **only accepted individual words**.
   Review both languages and explicitly confirm with Y.

Next word never starts a multi-word recording. It never automatically accepts an uncertain
prediction. Skipping Accept word discards that unaccepted proposal when you move on.
The percentage is unchanged model confidence, not measured recognition accuracy.

## Record: automatic multi-word session

Click **Record** / V. Recording starts immediately, without a countdown.

- **0–2 seconds** of still hands or confirmed no-hand detection: wait.
- At **2 seconds**: capture one word boundary; continue the same recording.
- **2–5 seconds**: wait for the next word. Meaningful movement resets the same timer.
- At **5 seconds**: automatically stop and process each individual segment once, in order.
  Marking the 2-second boundary does **not** restart the 5-second timer.

The recognised sequence and bilingual candidate sentence appear automatically after
processing. This separate recording result does not add words to the accepted single-word
buffer. Make sentence always operates on the single-word buffer; the recording candidate
is generated independently. Both remain proposals until explicit meaning confirmation.

The status shows the actual inactivity timer, movement magnitude, tracking warnings and
number of captured segments. The idle timer starts on the first reliably tracked still-hand
observation, including an initial static hold; qualifying that hold as a sign does not
restart the timer. Hands resting near the lower torso (waist/lap) may make small
whole-hand shifts without resetting the timer. This requires visible shoulders and
hips: the palm must be below 65% of the shoulder-to-hip height. Translation in that
zone has three times the normal movement tolerance; finger articulation and larger
movements still count as activity. An initial resting posture never creates a sign
clip by itself. This geometric heuristic does not recognize whether a movement is BIM;
low signing and resting can overlap and need live validation.
Sustained movement resets the timer. Motion uses wrist/palm/finger landmarks over several short
elapsed-time windows, avoiding the continuous speed bias caused by detector jitter.
Whichever hands remain reliably tracked can establish stillness; a hand seen earlier is
not permanently required. If shoulders are unavailable, visible hands continue to
establish stillness or movement using the last body reference (or a fixed image
reference if no pose has been acquired). Reacquiring shoulders resets motion comparison
for one frame so the coordinate change does not create a false movement.
After a valid sign begins, **no hands detected also counts as a pause**. A 0.3-second
detection-loss grace period filters brief dropouts; once confirmed, the pause is counted
from the first absent-hand observation, keeping the same 2s/5s thresholds. No hands before
a sign never completes a session. Camera stalls and unavailable hand landmarks remain
unknown and display a warning; they are not treated as deliberate pauses. Internal static holds can resemble word pauses; segmentation
is a motion heuristic, not a trained continuous-sign recogniser.

The full session is retained as lossless full-resolution RAM frames. Timestamped boundaries
provide separate views with short leading/trailing padding. Only individual clips enter
the original 64-frame V3 extractor, Transformer Geometry and TCN Geometry ensemble.
The complete multi-word video is never classified as one isolated sign. The recording
safety limits are 512 MiB, 300 seconds and 12 word clips; incomplete recordings are flagged.

## Controls

| Control | Action |
| --- | --- |
| Next word / N | Wait for and recognise one sign |
| Accept word / A | Add selected prediction once to the accepted word buffer |
| Make sentence / G | Generate from accepted individual words only |
| Record / V | Start multi-word recording immediately, or manually stop it |
| 1 / 2 / 3 | Choose a displayed single-word alternative before acceptance |
| J / K | Select a buffered word |
| [ / ] | Reorder selected buffered word |
| D / B | Delete selected / last accepted word |
| C | Clear accepted buffer |
| R | Cancel/reset current capture; keep previously accepted words |
| Y | Confirm the currently displayed supported candidate meaning |
| L / Q | Toggle landmarks / exit |

`--manual` enables SPACE as an additional manual isolated-word capture/stop fallback.
`--motion-threshold` configures body-relative movement sensitivity for live capture;
`--preview-width` adjusts preview detection resolution only. Neither changes inference
pixels or features. `--max-memory-mb` controls the RAM cap. Legacy `--settle-seconds` is
accepted for command compatibility; word boundaries use the separate 2-second pause.

## Original-video evaluation and checks

```sh
ml/.venv/bin/python ml/webcam_test.py --video /absolute/path/to/isolated_sign.mp4 --headless
ml/.venv/bin/python ml/webcam_test.py --cache /absolute/path/to/original_cache.npy
ml/.venv/bin/python ml/diagnose.py --manifest /absolute/path/to/test.csv \
  --root /absolute/path/to/dataset --output ml/test-results.json
ml/.venv/bin/python -m unittest discover -s ml -p 'test_*.py'
(cd ml && .venv/bin/python verify.py)
(cd ml && .venv/bin/python test_notebook_parity.py /Users/normanlee/Downloads/SuaraTangan_ML.ipynb)
```

The offline evaluator accepts CSV columns `path,label` and optional `split`, `source`
(`kaggle`/`live`) and original `cache` path. Use zero-based exported labels, not guessed
filenames. It supports `--reference-report` and `--mirror-ablation`; reports contain
measurements/predictions only, without saving webcam frames. Original Kaggle/live accuracy
comparison needs labelled original test videos and live trials; it is not established by
the arithmetic or motion-fixture tests. See [the investigation](DIAGNOSTIC_FINDINGS.md)
for preprocessing provenance and limits of the existing evidence.

## Browser BIM-to-text integration

Start both the local recognition service and frontend with one command from the repository root:

```sh
npm run dev
```

The launcher waits for the real models to load before opening the frontend server.
Ctrl+C stops both processes it started. An existing compatible recognition service
is reused. If the Python environment lives elsewhere, set `BIM_PYTHON` to its full
interpreter path. `npm run build` followed by `npm run preview` also starts local
inference and proxies the API.

Open `http://127.0.0.1:5173` and choose **Translate BIM to text**. Allow the
camera and use the single **Record** button inside the camera container. Sign
multiple words, pausing **1 second** to mark each word. Continuing to sign resets
the same pause timer; **2 seconds** of inactivity stops the whole recording.
The top-left camera overlay shows the pause timer, thresholds, word count and FPS.
The camera also has a minimal positioning guide: rounded corner brackets and a
head/shoulder outline stay white until live landmarks show a centered face,
visible shoulders/elbows/wrists, both hands inside the signing-space margins,
and sufficient room around the upper body; then the guide turns green.
The same check is used by the standalone webcam preview. Browser positioning
checks run before recording without buffering a recording or invoking inference.
The guide is visual assistance only and never gates capture, changes idle timing,
or establishes recognition quality.
The same sequence recorder and sentence generator used by the standalone tester
are reused. No standalone webcam window is launched.

Each word is recognized individually, then the conservative sentence generator
forms a bilingual candidate from all captured words. The patient confirmation
page opens automatically when a sentence can be formed. **Cross** rejects it and
returns to recording; **tick** shows the confirmed sentence on the doctor’s page.
Unreadable words, incomplete recordings and ambiguous word combinations request
a new recording/clarification instead of silently omitting words or inventing meaning.

The camera requests **60 fps at 1280×720**. The UI reports measured camera FPS;
hardware/browser limits may provide a lower native rate. MediaRecorder keeps
that native-rate video in browser RAM independently of network requests. Small
preview images are sent only for hands/body tracking and pause detection.
For lower latency, browser preview uploads use up to 640 pixels of width at JPEG
quality 0.8, with one request in flight and latest-frame sampling up to 60 Hz.
The old 150 ms positioning-check delay is removed. Browser hands and pose run on
every processed frame; the face result used only for framing is refreshed no more
often than every 100 ms. Standalone webcam tracking continues to run all three detectors per frame.
Hand and pose VIDEO tracking use presence/tracking thresholds of 0.6 to trigger earlier
reacquisition, with detection sensitivity kept at 0.5. These preview settings may
increase detection work; they are not a measured recognition-accuracy gain.
The landmark overlay renders on animation frames with adaptive display smoothing:
small jitter is damped while fast movements follow closely. Left/right identities
are kept separate; lost/stale landmarks are cleared. Canvas buffers are reused
instead of resized for every result. Smoothing never feeds back into idle detection
or the model. Native browser recording and full-resolution inference samples are unchanged.
After recording finishes, the browser decodes each word segment and sends **64 evenly
spaced full-resolution PNG samples per word** for the unchanged V3 feature extractor and
50-class ensemble. Recognition inference itself is not claimed to run at 60 fps.
Only the camera preview is mirrored. No standalone webcam window is launched.

Clips stay in RAM (64 MiB browser recording limit and 256 MiB service session
limit). Recording has a 60-second safety limit; no-sign or incomplete captures remain
on the capture page with an error. Sessions are released on leaving the page and
expire after 10 minutes without requests. No camera frames are written to disk.
Actual signing accuracy needs live validation; UI fixtures are not accuracy tests.

This service binds to loopback and is intended for local development. A static
frontend build alone cannot run Python inference; deployed hosting needs an API
route to a suitably hosted recognition service. The included Vite development and preview servers both provide the local API proxy.

### Ordered sentence groups and frontend presentation

The sentence engine now preserves noun/description groups in signing order. It
supports several descriptions for one location, several locations, and repeated
symptom words across different location groups. Matching descriptions can be
coordinated across locations. General symptoms remain separate from localized
symptoms. Ambiguous multi-location/multi-description combinations open a phrase
editor before patient confirmation. The compose API validates that edits retain
every recognized word, including repetitions; it cannot add or omit words.

The camera container follows the actual video dimensions to avoid letterboxing.
Processing screens share the reflective-orb animation adapted from the latest
loading reference video, with its black backdrop composited to white. Numeric sample counters are represented by an accessible progress
track. Reduced-motion settings use a static poster instead of the animation.

English speech input uses `en-SG`. Reading prefers an exposed Singapore English
Siri voice, then another Singapore English voice, then an available English voice.
Malay input/output continues to use `ms-MY`. Browser voice availability depends on
installed system voices and browser support; Siri Singapore is not bundled with
the app. The voice-input screen displays the actual selected reading voice.
