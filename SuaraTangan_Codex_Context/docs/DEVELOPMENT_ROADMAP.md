# Development roadmap

> Current web implementation scope: [Approved desktop web conversation flow](APPROVED_WEB_FLOW.md) supersedes older tablet, questionnaire, body-map and one-screen flow descriptions below. ML dataset and safety constraints remain in effect.

1. Inspect repo; agree design and stack; identify two scenarios after accessible user survey. Research and dataset acquisition reported complete; survey pending. Train and evaluate in parallel with design.
2. Build tablet-first web UI with mock services and state machine; test confirmation, fallback and clearing.
3. Integrate local Python recognition using saved model and exact preprocessing; test uploaded clips then webcam press-to-record. Preserve offline operation.
4. Verify vocabulary and rights; curate whole-message BIM clips, template library and visual cards. Add rule-based intent matching before considering local embeddings. Never stitch individual signs into unreviewed medical sentences.
5. Integrate context and teach-back; test two selected scenarios with consented simulated consultations; fix usability and recognition gaps.
6. Port to Android tablet (Flutter proposed); verify MediaPipe feature and TFLite prediction parity, Select TF Ops, camera permissions, performance and offline provisioning. Review clinical risks before any deployment.

Gate each phase with reproducible tests, documented decisions, actual metrics and owner approval. Do not set calendar deadlines without team capacity and project deadline. No application implementation in this context package.
