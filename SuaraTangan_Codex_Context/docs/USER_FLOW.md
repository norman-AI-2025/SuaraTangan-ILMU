# Doctor-led consultation flow

> Current web implementation scope: [Approved desktop web conversation flow](APPROVED_WEB_FLOW.md) supersedes older tablet, questionnaire, body-map and one-screen flow descriptions below. ML dataset and safety constraints remain in effect.

Based on the original clinic-equipped offline user-flow document, with proposed literacy-inclusive enhancements distinguished below.
1. Staff provision local BIM clips, templates and visuals once; verify offline readiness.
2. Doctor/nurse starts New consultation and turns tablet toward patient.
3. Patient sees fixed BIM introduction with captions; Start or Skip. Offer visual/assisted alternatives.
4. Patient signs a complete clip or taps symptom cards; selects duration and severity. Fill symptom, duration, severity, allergies and current medicine slots; unknown stays unknown.
5. Missing or uncertain information triggers clarification with large visual yes/no or alternative selections. Present candidate summary using accessible BIM/illustrations plus optional text. Patient confirms or redoes; only confirmed information reaches doctor.
6. Doctor types or (future, only if offline supported) speaks a message. Match reviewed template with exact clinician-entered slot values; preview and clinician Send. No match => Not available, never approximate.
7. Patient sees matching prerecorded BIM video, caption and relevant visual. Understood/Repeat; proposed teach-back for key instructions (patient demonstrates understanding; doctor verifies). Repeat or I don't understand stays available throughout.
8. Loop as needed. Optional family view with patient consent. Doctor ends consultation; clear ephemeral session by default.
## States
Idle → introduction → patient capture/visual response → candidate → patient confirmation → doctor review → doctor template preview → patient playback → understanding check → loop/end. Cancel, redo, repeat, fallback and end session must be explicit transitions. Doctor may initiate a question first; preserve a single session.
## Fallbacks
Camera failure → picture cards; speech failure → typing; no match or repeated failed communication → qualified interpreter/appropriate human support (paper only if suitable). Urgent needs → clinician's established emergency protocol, not model gating.
