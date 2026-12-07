# SuaraTangan-ILMU

SuaraTangan is a two-way **Bahasa Isyarat Malaysia (BIM)** communication prototype for consultations between Deaf patients and healthcare staff. A patient signs to a camera and reviews a bilingual text candidate. A doctor types or speaks a reply, reviews the proposed BIM signs, and confirms before an avatar plays them.

## What the project supports

| Feature | How it works |
| --- | --- |
| **BIM to text** | A local Python service recognises recorded signs and proposes text in English and Bahasa Melayu. The patient can review the result, resolve unclear word groups, or record again. |
| **Text or voice to BIM** | The doctor types a message or uses browser speech recognition. The translation engine checks the message against supported vocabulary and available avatar clips. |
| **Avatar library** | Browse and preview 113 individual clips, including the original 40 word clips and 44 Connector2 clips. |
| **Conversation history** | Review confirmed messages during the session. Select **End conversation → Close and clear** to clear the history and draft. |

## Run locally

For judges, the Vercel root page provides bootstrap commands that install missing prerequisites using Homebrew on macOS or WinGet on Windows, clone the repository, install dependencies, and launch the local frontend and recognition API. macOS may request administrator permission; Windows may show package-license prompts. The Windows ML stack is not yet verified; use the manual steps below if a package has no compatible wheel. If the repository is already cloned, run `bash scripts/setup-macos.sh` on macOS or `powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1` on Windows from its root.

Use a current Node.js release, Python 3.12, and a browser with camera access. The pinned Python environment was verified on macOS ARM64. A microphone is optional because doctor messages can be typed.

From the repository root:

```sh
npm ci
python3.12 -m venv ml/.venv
ml/.venv/bin/python -m pip install -r ml/requirements.txt
npm run dev
```

`npm run dev` opens the SuaraTangan app at <http://127.0.0.1:5173/frontend-design-ILMU/> once the local Python recognition API is ready. If the browser doesn't open, visit that URL manually. The recogniser uses model files in `ml/deployment/` and MediaPipe assets in `ml/landmarker_assets/`. To use a different Python environment, set `BIM_PYTHON` to the full path of its interpreter. See the [recognition guide](ml/README.md).

On Windows PowerShell, use `npm.cmd run dev` for a manual restart; it works without changing the PowerShell execution policy. The launcher allows five minutes for model startup. If the models are still loading at the timeout, set `BIM_STARTUP_TIMEOUT_SECONDS` to a higher value and retry. If Python reports an error, use that error to diagnose the failure rather than increasing the timeout.

### Optional ILMU setup

The distributed `.env.local` supplies the project owner's ILMU key. The local launcher loads it automatically when the bootstrap commands start the app; users do not need to enter a key. This file must be included in the published repository for fresh clones to receive it. To use your own key instead, edit `.env.local` or set `ILMU_API_KEY` in your environment, then restart the application. `ILMU_MODEL` defaults to `ilmu-mini-v3.3`. Omit the `VITE_` prefix.

BIM-to-text runs locally without an ILMU key. Text-to-BIM tries local translation first and can ask ILMU to interpret wording the local rules cannot resolve. The engine checks proposed meanings and signs before offering playback. ILMU receives submitted doctor text and translation context. Camera frames stay within the configured recognition service.

## Try a conversation

1. Select **Translate BIM to text** and allow camera access. Record a sign, then check the recognised word and generated text before confirming. For a sequence, pause for about one second between signs and two seconds to finish.
2. Select **Speak or type to BIM** to enter the doctor’s reply. Typed input is available if browser speech recognition or microphone access is unavailable.
3. Review the proposed interpretation and signs. Confirm to start the avatar sequence. Requests with unsupported meaning or missing clips may need to be rephrased.
4. Open **History** to see confirmed messages. Open **Quick messages** to browse individual avatar clips.

### Example scenario for judges

The guided website flow is currently in local development. On a build that includes it, open **Example scenario** from the home screen or sidebar. You can also use the same conversation with the regular camera and doctor input screens.

| Turn | Patient signs | Doctor types or says |
| --- | --- | --- |
| 1 | **DEMAM** (fever) | “Where do you hurt?” |
| 2 | **SAKIT-KEPALA** (headache) | “Are you tired?” |
| 3 | **PENAT** (tired) | “Please sit down and wait.” |

In the guide, watch each real-person tutorial, select **Try this sign on camera**, then review the recognised sign and generated text. After each patient turn, type or speak the doctor’s prompt and confirm the proposed avatar sequence. Select **Try your own message** after the third turn or **Exit scenario** at any time.

The tutorials require internet access. The guide was exercised in a browser with controlled recognition responses. Before demonstrating it live, try all three signs with the signer and camera you plan to use.

## How it works

### Patient signing

The browser records video in memory while the Python API tracks body and hand landmarks for positioning and pause detection. The browser sends 64 video samples per recorded word. The V3 ensemble classifies each segment, and the sentence engine proposes an English and Bahasa Melayu interpretation. Ambiguous or incomplete captures can require clarification, correction, or another recording.

The model covers 50 classes, including 40 word signs and 10 fixed sentences.

### Doctor replies

The translation engine combines local rules, vocabulary, and optional ILMU assistance to propose a sign sequence for supported English or Bahasa Melayu input. The avatar player resolves each sign through the [clip manifest](engine/text-to-bim/avatar-manifest.json). Playback requires explicit confirmation.

Speech transcription depends on browser and language support. The local development version also supports on-device speech through language packs where the browser offers them.

### Review and privacy

Avatar sequences and BIM phrasing are provisional and require review by fluent BIM users before clinical use. Check the recognised text and the proposed signs during each exchange.

Camera samples are handled in memory by the browser and the configured recognition service. Confirmed messages are held in memory for the active session. Speech processing follows the selected browser and speech mode.

## Project structure

| Path | Purpose |
| --- | --- |
| `frontend-design-ILMU/` | Application shell, navigation, and visual styling |
| `src/` | React and TypeScript components for capture, review, speech, and avatar playback |
| `ml/` | Python recognition API, model assets, sentence composition, and webcam tester |
| `engine/text-to-bim/` | Translation rules, semantic checks, vocabulary, and avatar manifest |
| `3D_avatar/v2/` | BIM avatar video library |
| `scripts/` | Local frontend and recognition launcher |
| `tests/` | JavaScript and browser tests |

## Build and verify

```sh
npm test
npm run build
```

With `npm run dev` active in another terminal and Google Chrome installed:

```sh
npm run test:e2e
```

Set `PLAYWRIGHT_CHANNEL` to use another installed Chromium channel. Browser tests use controlled fixtures. Live recognition accuracy and speech performance need separate evaluation.

Run the Python checks from the configured environment:

```sh
cd ml
.venv/bin/python -m unittest test_ilmu_language test_sentence_engine test_web_api
```

## Preview and hosting

Run `npm run build` followed by `npm run preview` to preview the production build with the local API. The build includes the frontend and avatar assets. A hosted deployment also needs a Python service reachable through `/api/bim` and HTTPS for camera and microphone access.

## Further documentation

- [Recognition setup and webcam tester](ml/README.md)
- [Text-to-BIM engine](engine/text-to-bim/README.md)
- [Project scope and design decisions](SuaraTangan_Codex_Context/README.md)
- [Conversation workflow](SuaraTangan_Codex_Context/docs/APPROVED_WEB_FLOW.md)
