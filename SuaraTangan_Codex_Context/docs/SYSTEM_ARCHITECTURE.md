# Proposed architecture and contracts

> Current web implementation scope: [Approved desktop web conversation flow](APPROVED_WEB_FLOW.md) supersedes older tablet, questionnaire, body-map and one-screen flow descriptions below. ML dataset and safety constraints remain in effect.

Web first: React + TypeScript + Tailwind, local FastAPI/Python. Browser captures complete user-authorised clip; prefer bounded in-memory transfer to localhost, no video retention or logging. Browser camera needs secure context (localhost qualifies). No external API at runtime. Mobile target: Flutter Android with native MediaPipe Tasks and compatible LiteRT runtime; port UI/backend logic, reuse assets and validated model contract. Verify actual device support before committing.

Suggested layout (adapt existing repo): frontend/, backend/, ml_engine/, assets/, tests/, docs/. Keep recognition, context, message retrieval and session logic separate. No large binary assets in Git by default.

Proposed API (versioned, localhost only): GET /health (offline/model/assets readiness); POST /recognize (bounded clip, returns top-k numeric IDs, scores, status, model version); POST /templates/match (text, returns exact supported template candidates or unavailable); POST /session/confirm (candidate id and explicit confirmation); POST /session/end (clear data). Define schemas before coding; do not persist patient data by default. Reject unsupported or ambiguous requests and missing assets. Mock responses marked mock; no fake AI confidence in production.

Recognition response is a candidate, never a clinical fact. Context slots hold value, provenance and confirmation state. Template record: id, approved source wording, language, permitted slots/types, BIM clip reference, visual reference, validation status, asset rights. No matching a patient statement to a doctor question merely by shared words. Never generate or infer dose/date/quantity.
