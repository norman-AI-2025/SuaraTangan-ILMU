# SuaraTangan web prototype

SuaraTangan is a doctor-operated, desktop-first conversation prototype for communication with Deaf patients. It uses the ILMU frontend design, shared React/TypeScript translation components and a local Python recognition service. The browser shows one interaction screen at a time, with clinic navigation in a drawer and BIM playback on its own screen. The approved monochrome styling remains.

## Run locally

The ILMU design is the main frontend at <http://127.0.0.1:5173/>.
The existing <http://127.0.0.1:5173/frontend-design-ILMU/index.html> URL serves the same application.
Both use real local recognition, browser speech input and avatar video playback.

```sh
npm install
npm run dev
```

`npm run dev` starts the Python recognition service and Vite together. Python
dependencies and models must already be provisioned as described in [ml/README.md](ml/README.md).
The 69 avatar videos are packaged as external assets in production builds.

### Automatic ILMU language assistance

Copy [.env.example](.env.example) to `.env.local`, fill in `ILMU_API_KEY`, and
restart `npm run dev`. The default model is `ilmu-mini-v3.3`; `ILMU_MODEL` can
override it. Never put the key in browser code or use a `VITE_` prefix.
The backend reads only these two variables; local env files are ignored by Git.

ILMU assistance is used only for Text-to-BIM. BIM-to-text uses the original local
Python recognition and sentence composition API, including phrase-group clarification,
without ILMU requests or an API key. Text-to-BIM
supports input-specific compositions using the full 69-clip dictionary, including
AND/DAN, BECAUSE/KERANA, FOR/UNTUK, need, want, can, quantities and supported
present-tense clauses. ILMU proposes a sequence and equivalent wording; local
composition rules independently check the source, sign order and paraphrase before
confirmation can enable preview. Exact formulas and legacy catalogue matching
remain available. Provider JSON alone never authorizes playback.
ILMU cannot unlock unsupported vocabulary, quantities, facial cues or missing clips.
Timeout, malformed output and provider errors preserve the local fallback.

Requests use the [ILMU chat API](https://docs.ilmu.ai/docs/api/chat-completions)
with JSON output, an eight-second selection timeout (12 seconds for composition), bounded concurrency and
`X-ILMU-No-Capture: true`. Only explicitly submitted Text-to-BIM text and its sign draft are
sent, never camera frames. Calls run outside the recognition lock.

### Avatar previews and coverage

[The manifest](engine/text-to-bim/avatar-manifest.json) lists every supplied clip
and its literal filename-derived gloss. All 69 clips can be searched and previewed
individually. A sentence can be previewed only when the local formula has complete
clip coverage, no missing non-manual marker, and the doctor confirms the interpretation on
a dedicated confirmation page. Confirming opens a separate video playback page.
This is an explicitly unvalidated prototype preview, not approved medical playback;
the engine's `readyForPlayback` remains false. Similar names such as `SAKIT` and
`KESAKITAN` are not automatically treated as interchangeable.

Verification: `npm test`, `npm run build`, and (with the dev server running and
Google Chrome installed) `npm run test:e2e`. Set `PLAYWRIGHT_CHANNEL` to use another
installed Chromium channel. Browser tests use fake camera devices and mocked ILMU
responses; they do not establish recognition accuracy or live provider availability.
Python boundary checks: run `python -m unittest test_ilmu_language test_sentence_engine test_web_api`
from the `ml` directory using its configured environment.

Open `http://127.0.0.1:5173/`. Run `npm run build` to type-check and build. Local recognition requires the Python service started by the dev command. Local formulas and avatar preview require no cloud account or database. ILMU and browser speech recognition require network access.

## Try the conversation

1. Start a guided conversation and choose Patient signs or Doctor speaks, or open either translation direction from the navigation.
2. BIM-to-text requests camera access and connects to the local recognition model. Record signs, resolve phrase groups if needed, and confirm the intended translation before sharing it.
3. Doctor voice input transcribes real browser speech; text input is also available. Review the message, request translation, and confirm the interpretation before avatar playback.
4. Missing vocabulary, clips or required facial cues block playback. Quick messages opens the actual avatar library; individual clip previews are not complete translated sentences.
5. History contains confirmed messages only. End conversation and choose Close and clear to erase temporary messages and drafts.

The frontend has no simulated capture, transcription or playback fallback. Unavailable services and permissions produce explicit errors. Avatar previews remain unvalidated prototypes.

For approved scope, architecture and safety constraints, see [the project context](SuaraTangan_Codex_Context/README.md) and [the current workflow](SuaraTangan_Codex_Context/docs/APPROVED_WEB_FLOW.md).

## Standalone Text-to-BIM candidate engine

See [the engine documentation](engine/text-to-bim/README.md) for fifteen configurable, provisional sentence formulas, semantic extraction, synonyms, non-manual annotations and explicit unsupported/ambiguous/linguistic-validation outcomes. Run `npm test` for translation and speech-lifecycle tests. The engine now connects to the frontend's prototype avatar preview; it remains separate from the BIM-to-text recognition model.
