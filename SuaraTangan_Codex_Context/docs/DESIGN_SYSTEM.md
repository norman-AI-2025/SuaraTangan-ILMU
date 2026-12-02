# Proposed design system

> Current web implementation scope: [Approved desktop web conversation flow](APPROVED_WEB_FLOW.md) supersedes older tablet, questionnaire, body-map and one-screen flow descriptions below. ML dataset and safety constraints remain in effect.

Tablet-first landscape, responsive for laptop and portrait where feasible. Doctor dashboard opens first; one consultation with distinct doctor-facing and patient-facing views. Suggested palette teal #087F8C, navy #153E50, background #F4F7F9, high-contrast text. Inter or system font; local assets only. Validate contrast, large touch targets (aim 48 CSS px or larger), focus, keyboard operation and visible state. Never rely on colour alone.

Doctor screens: dashboard/new consultation, workspace with confirmed slots, message composer and reviewed template preview, summary/end. Patient screens: introduction BIM, sign capture start/stop, visual symptom cards/body map, candidate confirmation, video playback/replay, teach-back and fallback. One question per patient screen, large uncluttered controls, no reading required to navigate. Text optional; bilingual labels proposed, not substitutes for BIM. Use validated illustrations rather than emoji; test actual comprehension. Show recording state, camera permission failures, offline readiness and clear stop/redo controls. Keep hand/face visible. No patient-facing confidence percentage as sole confirmation.

UI should be prototyped with explicit mock data before connecting ML. Do not use unverified medical videos or pretend a placeholder is translated BIM.
