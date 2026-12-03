# SuaraTangan frontend

This design is the application's primary frontend, available at both
<http://127.0.0.1:5173/> and <http://127.0.0.1:5173/frontend-design-ILMU/index.html>.
Run `npm run dev` from the repository root to start Vite and the local recognition API.
Use `npm run build` and `npm run preview` to serve the production build.
Opening the HTML directly through file:// is unsupported.

## Connected features

- BIM-to-text uses the original local Python recognition and sentence composition
  API, shared camera, positioning, phrase editing and patient confirmation.
  This direction makes no ILMU requests and needs no API key.
- Doctor voice input uses browser speech recognition; denied permissions or missing
  browser support produce an error and allow typed input. The keyboard icon switches
  to a separate text composer. Finishing speech or submitting typed text opens
  confirmation; only explicit confirmation starts video playback.
- Text-to-BIM uses the local formula catalogue, input-specific combinations of
  existing signs/connectors, and automatic ILMU composition/paraphrase matching.
  Confirmation opens a separate page that plays actual avatar video clips.
- Quick messages opens the searchable library of all 69 supplied avatar clips.
  The translator accepts custom sentences without recommended-reply buttons or
  library tabs in the input view.
- Confirmed patient messages and doctor-approved interpretations enter temporary
  in-memory history. Doctor history entries return to translation and review before
  playback. Patient entries can be read aloud with browser speech synthesis.
- End conversation opens history review. Close and clear removes messages and drafts,
  stops active media, and returns to the welcome screen.
- Navigation releases camera, microphone, recognition requests and playback resources.
  Only the sidebar size preference persists in browser storage.
- On desktop the sidebar stays visible while scrolling and can minimize to an
  icon rail. Smaller screens retain the slide-out navigation drawer.

No simulated recognition, fabricated transcription, placeholder introduction,
playback progress timer or screen demo switcher remains in this frontend.
Missing service/model support is reported instead of producing simulated results.

## Language assistance and coverage

Set ILMU_API_KEY in the root gitignored .env.local file and restart the server.
The key stays on the Python backend. Submitted text/recognized word labels may be
sent to ILMU only for Text-to-BIM; BIM-to-text stays local. Video is never sent
to ILMU. Local formulas remain authoritative.
Unsupported messages, missing clips and missing facial/head cues block sentence
preview. The avatar library and sentence formulas remain unvalidated prototypes;
removing simulated UI does not establish clinical or linguistic validity.
