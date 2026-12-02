# Decision register

> Current web implementation scope: [Approved desktop web conversation flow](APPROVED_WEB_FLOW.md) supersedes older tablet, questionnaire, body-map and one-screen flow descriptions below. ML dataset and safety constraints remain in effect.

## Confirmed by owner / project history
Clinic-equipped doctor-operated mobile app; web prototype first for experimentation (recommended approach, confirm implementation stack); target Deaf users with limited reading literacy; train all 40 words + 10 sentences; choose two MVP scenarios later; use existing Kaggle videos for potential playback; offline-first. Original flow requires reviewed templates, confirmation, no raw video stored, no diagnosis or interpreter replacement.
## Current notebook decisions (experimental)
MediaPipe Tasks, 64x243 feature contract, 50-class LSTM, official word split plus filename-derived sentence split, Amy held out for sentences, signer-disjoint validation where possible. Do not silently change splits or interpret numeric labels as verified meanings.
## Proposed, not final
React/TypeScript/Tailwind/FastAPI then Flutter Android; landscape tablet; teal/navy design; visual teach-back; candidate emergency communication and general consultation scenarios; engineering metric targets.
## Open questions / blockers
Survey with actual Deaf users; exact scenarios; full verified ID-to-BIM meaning map; asset redistribution rights; actual final model metrics and mobile export compatibility; supported clinician message catalogue; tablet hardware; repository contents and branch not inspected; data retention governance. Review with owner before implementation.
