# ML documentation — inspected notebook contract
Dataset version observed: Kaggle v2, 1,040 MP4s under dataset_2/dataset_2. Two headerless CSVs msl_medical_train_kaggle_fixed.csv and msl_medical_test_kaggle_fixed.csv contain path and zero-based class ID. Resolve basename uniquely, cross-check filename suffix ID minus one. Official 677 train and 160 test recordings cover IDs 0–39. Remaining 203 files have sign IDs 41–50, inferred labels 40–49; semantic mapping not verified. Seven provisional signer IDs: Albert, Amy, Choo, Ernest, Joel, Sue, Sue_mum. Official word split has signer overlap.

| Sign ID | Count |
|---|---:|
|41|18|
|42|19|
|43|21|
|44|21|
|45|19|
|46|21|
|47|21|
|48|21|
|49|21|
|50|21|

Missing relative to 3 takes per 7 signers: 41 Choo (3), 42 Sue_mum (2), 45 Choo (2). This is a recording coverage gap, not proof of lost files. Verify meanings and provenance with dataset authors/BIM users. No medical label names invented.

Current custom split holds Amy's 30 sentence clips out; 173 sentence train pool. Combined pool 850, test 190 before extraction/deduplication. GroupShuffleSplit by signer from pool for validation (~20% groups); all classes required. Amy can still occur in word train; neither combined nor sentence evaluation guarantees completely unseen signers. Exact hash overlap across train/test rejected; dedup training only. Test extraction failures stop evaluation. Report counts after preprocessing.

## Exact preprocessing contract (current notebook)
Python 3.13 targeted; mediapipe==0.10.35 Tasks IMAGE-mode hand/pose/face. T=64, D=243. Sample up to 64 evenly spaced frame indices across complete clip, RGB unmirrored; skip unreadable frames; resample available sequence to 64 by rounded linspace. Reject if no hand ever detected. Feature order: left hand 21 xyz, right hand 21 xyz, pose indices 0–24 xyz, face indices [1,33,133,362,263,61,291,13,14,70,300,105,334] xyz, then left/right/pose presence flags. Highest-score hand per handedness. Normalise detected xyz with shoulder midpoint (pose 11/12) and shoulder xy distance floored at .05; fallback center [.5,.5,0], scale 1 if no pose. Missing groups zero. Float32. Match exact preprocessing across platforms; compare golden test features before deployment. Model assets in landmarker_assets/hand.task, pose.task, face.task (not generic guessed filenames). 

## Training / outputs
Stacked LSTM 96 (return sequences), dropout .3, LSTM 64, Dense 64 ReLU, dropout .3, Dense 50 softmax. Adam .001, sparse categorical crossentropy, balanced class weights, max 60 epochs, batch 32, early stopping val_loss patience 10, seed 42. Labels JSON is ordered list of two-character numeric strings. best.keras, labels.json, training.csv, split.csv, manifest_review.csv, extraction_errors.csv, classification_report.csv, confusion_matrix.csv, official_words_classification_report.csv, custom_sentences_classification_report.csv, expected suara_tangan.tflite. Output path /content/drive/MyDrive/SuaraTangan/ML training/Output. TFLite Select TF Ops may require compatible runtime. Confirm export/inference parity.

## Testing
Evaluate official word and custom sentence tests separately and combined; report macro F1, per-class recall, confusion matrix, counts and extraction failures. New-signer holdout and consented real-user clips are separate tests. Calibrate rejection on validation with unsupported/incomplete signs and idle movement, never test. Softmax is not calibrated correctness. Start press-to-record/stop then classify complete clip; no claim of continuous translation. Actual final trained metrics not verified in this handoff. Keep training notebook as source of truth and reconcile any newer changes before integration.
