# SuaraTangan frontend redesign — design mock

A standalone visual redesign of the whole SuaraTangan frontend. It is a **pure mock**:
no services, engines, camera, microphone or models are connected, and nothing in the
main app (`src/`, `ml/`, `engine/`) was changed.

## View it

Open `index.html` directly in a browser — no build, no dependencies, no server:

```sh
open frontend-design-ILMU/index.html
```

Click through the flow, or use the **Screens** button (bottom-right) to jump to any
screen directly.

## What it redesigns, and why

These address the issues found when reviewing the current frontend:

1. **Readable type and AA contrast.** Body text is 14–15px minimum (patient-critical
   text 17–34px), and no text is lighter than `#6b6b6b` on white (≈ 5.6:1). The old
   design's 9px `#999` labels are gone.
2. **Errors and uncertainty are unmistakable.** Alerts render as black inverted bars
   with a warning glyph; uncertain translations carry a black "check carefully" flag.
   They can never be mistaken for neutral notes.
3. **The safety checkpoint is the hero.** On the doctor confirmation screen, the
   editable transcript is the largest element on the page, with a short checklist of
   what to verify. Chrome is quiet; the thing being verified is loud.
4. **One navigation path.** A single left rail (drawer on small screens) instead of
   five overlapping navigation surfaces. Playback progress is a read-only bar, not a
   draggable fake scrubber.
5. **One CSS generation.** `styles.css` is a small token-based system written in one
   pass — no stacked layout generations and no `!important` layers.

## Screens included

Welcome, introduction, direction choice, medical question, patient capture (fake
recording timers), processing, patient confirmation (plus the word-group editor
variant), doctor patient view, doctor voice input with fake live listening, doctor
text input, doctor confirmation, BIM playback, quick messages, history, and end-of-
conversation review.

## What is mocked

- Recognition, confidence values, timers, voice levels, playback progress: all fake
  values driven by `setTimeout`/`requestAnimationFrame` in `app.js`.
- "Confirm" actions append to an in-memory message list that the history and ending
  screens read; "Close and clear" resets it. Nothing persists, nothing is sent.
- The 🇸🇬 English pill reflects the real speech service's `en-SG` locale (the old
  design used a UK flag).

## Not included

No connection to `/api/bim`, the text-to-BIM engine, MediaPipe, or any model. This
folder is a design artifact for discussion — porting any of it into the React app
would be a separate task.
