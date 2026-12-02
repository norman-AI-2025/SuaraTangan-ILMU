# Codex instructions — Suara Tangan
Read README.md and all docs before changing code. Inspect existing repository, branch, dependencies and git status; preserve unrelated changes. Prefer small tested changes; never force-push or commit private data, credentials, raw videos, model binaries or unapproved assets. Ask before changing stack, clinical scope, data split or model contract. An explicit user implementation request authorizes implementation; do not block it on a separate plan approval.

## Non-negotiable product constraints
Doctor-operated, same-device desktop browser conversation with one active screen at a time; patient interacts and confirms their own responses. The application is a natural bidirectional translator, with doctor voice as the primary input, text and quick messages as alternatives, and BIM signing for patient input. Offline local mock functionality after provisioning; browser speech recognition may need network access. No diagnosis, treatment recommendations, free-form generated medical BIM messages, automatic sending of AI guesses or raw patient video persistence. Use exact reviewed video templates only; unsupported messages must fail closed. Escalate to qualified human communication support as needed. Session cleared by default; no patient accounts for MVP. Do not add body maps, mandatory questionnaires, native mobile frames or a PWA.

## Engineering constraints
Separate UI, camera, recognition, speech, state and template retrieval modules. Current app: React/TypeScript/Tailwind and local mock services, without backend infrastructure. Mobile development is outside this phase. Mock explicitly until real artifacts and clinically reviewed BIM videos are available. Preserve model preprocessing and numeric label ordering exactly; never invent medical meanings. Treat test data as held-out; do not tune on it. Run tests and report actual results, blockers and assumptions. Never claim clinical readiness.

## UI Design Source of Truth

The images in docs/design-references/ are the primary
visual references for all frontend development.

Reproduce their visual design as closely as possible,
while adapting the content, components and interactions
to Suara Tangan's functional requirements.

Accessibility and medical safety requirements take
precedence when conflicts arise.

