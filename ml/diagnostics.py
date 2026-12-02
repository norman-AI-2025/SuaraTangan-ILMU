"""Measurements only: no confidence calibration, landmark repair or label forcing."""
import json
from pathlib import Path

import numpy as np
from glosses import GLOSSES, gloss

GROUP_SIZES = {'left': 21, 'right': 21, 'pose': 25, 'face': 13}
FACE_IDS = [1,33,133,362,263,61,291,13,14,70,300,105,334]


def canonical_label(value, *, words_only=False):
    text = str(value).strip()
    if not text.isascii() or not text.isdigit():
        raise ValueError('Use an exported numeric class label, e.g. 00 or 39')
    index = int(text)
    if not 0 <= index < (40 if words_only else len(GLOSSES)):
        raise ValueError('Class label is outside the supported vocabulary')
    return f'{index:02d}'


def select_hands(hand_result):
    sides = {}
    for landmarks, categories in zip(hand_result.hand_landmarks, hand_result.handedness):
        if not categories:
            continue
        category = categories[0]
        side = category.category_name.lower()
        if side in ('left', 'right') and (side not in sides or category.score > sides[side][0]):
            sides[side] = (category.score, landmarks)
    return sides


def detection_quality(results):
    """Detector presence, not sign validity. Missing means an absent landmark group."""
    hand, pose, face = results
    sides = select_hands(hand)
    groups = {side: sides.get(side, (0, None))[1] for side in ('left', 'right')}
    groups['pose'] = pose.pose_landmarks[0][:25] if pose.pose_landmarks else None
    groups['face'] = [face.face_landmarks[0][i] for i in FACE_IDS] if face.face_landmarks else None
    present = {name: points is not None for name, points in groups.items()}
    missing = sum(size for name, size in GROUP_SIZES.items() if not present[name])
    points = [point for group in groups.values() if group is not None for point in group]
    offscreen = sum(not (0 <= p.x <= 1 and 0 <= p.y <= 1) for p in points)
    pose_points = groups['pose'] or []
    visibility = [float(getattr(p, 'visibility', 0) or 0) for p in pose_points]
    shoulder_scale = None
    if pose_points:
        a, b = pose_points[11:13]
        shoulder_scale = float(np.linalg.norm([a.x-b.x, a.y-b.y]))
    return {
        'present': present, 'raw_hand_count': len(hand.hand_landmarks),
        'handedness_scores': {side: float(value[0]) for side, value in sides.items()},
        'missing_landmark_percent': 100 * missing / 80,
        'out_of_frame_landmark_count': offscreen,
        'pose_visibility_mean': float(np.mean(visibility)) if visibility else None,
        'pose_low_visibility_count': sum(v < .5 for v in visibility),
        'shoulder_xy_scale': shoulder_scale,
        'shoulder_scale_floored': shoulder_scale is not None and shoulder_scale < .05,
        'pose_normalization_fallback': not present['pose'],
    }


def extraction_report(qualities, *, total, targets, successful, resampled):
    n = len(qualities)
    groups = {name: {'detected_frames': sum(q['present'][name] for q in qualities),
                     'sampled_frames': n,
                     'presence_transitions':sum(a['present'][name]!=b['present'][name] for a,b in zip(qualities,qualities[1:])),
                     'detection_percent': 100 * sum(q['present'][name] for q in qualities) / n if n else None}
              for name in GROUP_SIZES}
    return {
        'input_frames': total, 'target_indices': [int(i) for i in targets],
        'successful_indices': [int(i) for i in successful],
        'sampled_frames': n, 'failed_sample_reads': len(targets)-n,
        'resample_indices': [int(i) for i in resampled], 'output_frames': len(resampled),
        'unique_output_samples': len(set(resampled)), 'groups': groups,
        'missing_landmark_percent': float(np.mean([q['missing_landmark_percent'] for q in qualities])) if n else None,
        'no_hand_sample_percent': 100 * sum(not (q['present']['left'] or q['present']['right']) for q in qualities) / n if n else None,
        'pose_fallback_frames': sum(q['pose_normalization_fallback'] for q in qualities),
        'out_of_frame_landmark_observations':sum(q['out_of_frame_landmark_count'] for q in qualities),
        'handedness_mean_scores':{side:float(np.mean([q['handedness_scores'][side] for q in qualities if side in q['handedness_scores']]))
                                  for side in ('left','right') if any(side in q['handedness_scores'] for q in qualities)},
        'shoulder_scale_floor_frames': sum(q['shoulder_scale_floored'] for q in qualities),
        'frames': qualities,
        'missing_definition': 'Absent groups weighted by 21 left + 21 right + 25 pose + 13 face = 80 landmarks; not per-point confidence.',
        'inference_mirrored': False, 'sampling': 'rounded frame-index linspace; no time interpolation',
    }


def capture_timing(timestamps, *, elapsed=None, stop_reason='completed'):
    delta = np.diff(timestamps)
    span = timestamps[-1]-timestamps[0] if len(timestamps) > 1 else 0.
    return {
        'frame_count': len(timestamps), 'duration_seconds': float(span),
        'wall_duration_seconds': elapsed,
        'effective_fps': (len(timestamps)-1)/span if span > 0 else None,
        'frame_interval_ms': {'min': float(delta.min()*1000), 'median': float(np.median(delta)*1000),
                              'max': float(delta.max()*1000)} if len(delta) else None,
        'timestamps_seconds': [float(t-timestamps[0]) for t in timestamps],
        'stop_reason': stop_reason,
    }


class DiagnosticSession:
    """Score raw predictions before corrections; extraction failures count as misses."""
    def __init__(self, reference=None):
        self.trials = []
        self.recordings = []
        if reference:
            document = json.loads(Path(reference).read_text())
            if document.get('schema_version') != 1:
                raise ValueError('Unsupported diagnostic report schema')
            self.trials.extend(document['trials'])
            self.recordings.extend(document.get('recordings',[]))

    def record(self, *, source, expected, result=None, error=None, quality=None, capture=None, path=None):
        expected = canonical_label(expected) if expected is not None else None
        trial = {'id': len(self.trials)+1, 'source': source, 'expected': expected,
                 'result': result, 'error': error, 'quality': quality,
                 'capture': capture, 'path': str(path) if path is not None else None,
                 'corrected_word': None}
        self.trials.append(trial)
        return trial

    def summary(self):
        summary = {}
        for source in sorted({t['source'] for t in self.trials}):
            trials = [t for t in self.trials if t['source'] == source]
            labelled = [t for t in trials if t['expected'] is not None]
            per_class = {}
            for label in sorted({t['expected'] for t in labelled}):
                rows = [t for t in labelled if t['expected'] == label]
                correct = top3 = word_correct = 0
                members = {}
                confusion = {}
                for trial in rows:
                    result = trial['result']
                    predictions = result['all_top_three'] if result else []
                    predicted = predictions[0]['label'] if predictions else '<extraction failed>'
                    confusion[predicted] = confusion.get(predicted, 0)+1
                    correct += predicted == label
                    top3 += any(p['label'] == label for p in predictions)
                    word_correct += bool(result and result.get('word_top_three',result['top_three'])[0]['label'] == label)
                    for member in result['members'] if result else []:
                        key = member['name']
                        members[key] = members.get(key, 0)+(member['top_three'][0]['label'] == label)
                per_class[label] = {**gloss(label), 'attempts': len(rows), 'correct': correct,
                                    'accuracy': correct/len(rows), 'top_three_correct': top3,
                                    'top_three_accuracy': top3/len(rows),
                                    'word_filtered_correct': word_correct,
                                    'member_correct': members, 'member_accuracy':{name:count/len(rows) for name,count in members.items()},
                                    'confusion': confusion,
                                    'extraction_failures': sum(t['error'] is not None for t in rows)}
            correct = sum(r['correct'] for r in per_class.values())
            missing = [t['quality']['missing_landmark_percent'] for t in trials
                       if t.get('quality') and t['quality'].get('missing_landmark_percent') is not None]
            summary[source] = {'attempts': len(trials), 'labelled_attempts': len(labelled),
                               'correct': correct, 'accuracy': correct/len(labelled) if labelled else None,
                               'extraction_failures': sum(t['error'] is not None for t in trials),
                               'mean_missing_landmark_percent': float(np.mean(missing)) if missing else None,
                               'per_class': per_class}
        comparison = {}
        for label in sorted(set(summary.get('live', {}).get('per_class', {})) & set(summary.get('kaggle', {}).get('per_class', {}))):
            live = summary['live']['per_class'][label]
            kaggle = summary['kaggle']['per_class'][label]
            comparison[label] = {'live_accuracy': live['accuracy'], 'kaggle_accuracy': kaggle['accuracy'],
                                 'accuracy_delta_live_minus_kaggle': live['accuracy']-kaggle['accuracy'],
                                 'live_attempts': live['attempts'], 'kaggle_attempts': kaggle['attempts']}
        return {'by_source': summary, 'live_vs_kaggle': comparison,
                'scoring': 'Unrestricted 50-class top-1 before user corrections; failures count as incorrect. Unlabelled attempts excluded from accuracy.'}

    def save(self, path):
        destination = Path(path)
        if destination.suffix.lower()!='.json':
            raise ValueError('Diagnostic reports must use a .json path (measurements only)')
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_suffix(destination.suffix+'.tmp')
        temporary.write_text(json.dumps({'schema_version': 1, 'summary': self.summary(), 'trials': self.trials,
                                        'recordings':self.recordings}, indent=2, allow_nan=False))
        temporary.replace(destination)
