# SuaraTangan web prototype

SuaraTangan is a doctor-operated, desktop-first conversation prototype for communication with Deaf patients. It uses React, TypeScript, Tailwind CSS and local mock services. The browser shows one interaction screen at a time, with clinic navigation in a drawer and BIM playback on its own screen. The approved monochrome styling remains.

## Run locally

```sh
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`. Run `npm run build` to type-check and build. No backend, account, database or internet connection is needed for the mock flow after dependencies are installed. Browser speech recognition may require network access; use the clearly labelled mock speech option for offline testing.

## Try the conversation

1. The app opens on the introduction screen. Play or skip the introduction, then choose **Patient signs** or **Doctor speaks**. Use the top-left **Back** button to return to the previous app screen; it stops active capture without clearing confirmed messages. Closing a conversation clears its data and returns to the introduction.
2. On the patient screen, the camera opens automatically where permission is available. There are no recording controls. Choose **Simulate BIM recognition** to test a mock prediction; live frames are not analysed or saved.
3. Confirm the simulated patient translation. The doctor can read it and play it with browser text-to-speech.
4. Opening the doctor voice or text input screen requests microphone permission (except explicit mock/demo modes). This permission check immediately releases the microphone; on the voice screen, tap the speaking video to start or stop listening. The video responds to microphone input levels. Two seconds of silence stops listening and opens confirmation, including an empty, non-sendable draft if no speech was recognised. The mock speech link and keyboard remain available. Review and edit the complete draft before confirming it.
5. Exact local templates open the black mock BIM Playback panel. Continue to another patient response and repeat the loop. Quick medical messages and history are available from the left navigation.
6. Select **End conversation**, review confirmed messages, then **Close and clear** to remove temporary session data.

The **Developer demo** control in the clinic menu offers recognition, speech, camera and video failure modes and Reset Demo. All generated predictions, confidence scores, transcriptions and playback states are labelled as mock. No validated BIM assets, real model inference, diagnosis or treatment recommendations are included. Unsupported doctor messages fail closed.

For approved scope, architecture and safety constraints, see [the project context](SuaraTangan_Codex_Context/README.md) and [the current workflow](SuaraTangan_Codex_Context/docs/APPROVED_WEB_FLOW.md).

## Standalone Text-to-BIM candidate engine

See [the engine documentation](engine/text-to-bim/README.md) for fifteen configurable, provisional sentence formulas, semantic extraction, synonyms, non-manual annotations and explicit unsupported/ambiguous/linguistic-validation outcomes. Run `npm test` for translation and speech-lifecycle tests. The engine is deliberately not connected to the frontend, BIM-to-Text model or animation playback.
