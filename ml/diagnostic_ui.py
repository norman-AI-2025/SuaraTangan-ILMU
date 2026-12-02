"""OpenCV keyboard label entry and diagnostic text, independent of inference."""
from diagnostics import canonical_label
from glosses import gloss


class LabelEntry:
    def __init__(self): self.cancel()

    def cancel(self): self.active = False; self.purpose = ''; self.text = ''; self.error = ''

    def start(self, purpose):
        self.active = True; self.purpose = purpose; self.text = ''; self.error = ''

    @property
    def prompt(self):
        return f'{self.purpose.upper()} class ID ({"00-49" if self.purpose=="expected" else "00-39"}): {self.text}_ | Enter apply | Esc cancel '+self.error

    def feed(self, key):
        if key == 27: self.cancel(); return None
        if key in (8,127): self.text = self.text[:-1]; self.error = ''; return None
        if ord('0') <= key <= ord('9') and len(self.text) < 2:
            self.text += chr(key); self.error = ''
        if key in (10,13):
            try: label = canonical_label(self.text,words_only=self.purpose!='expected')
            except ValueError as error: self.error = str(error); return None
            result = (self.purpose,label); self.cancel(); return result
        return None


def ranked_text(predictions):
    return ' | '.join(f"{p['label']} {p['en']} {p['confidence']:.1%}" for p in predictions)


def prediction_rows(result, *, detailed=True, prefix=''):
    rows = [(prefix+'Ensemble (50 classes): '+ranked_text(result['all_top_three']),.64,(100,230,255))]
    if result['word_filter_changed_winner']:
        rows.append(('WARNING: word filter changes winner; raw model predicts a fixed sentence. Review explicitly.',.6,(80,150,255)))
    if detailed:
        for member in result['members']:
            rows.append((prefix+member['architecture']+': '+ranked_text(member['top_three']),.6,(210,210,210)))
    return rows


def diagnostic_rows(quality,session,expected,current_trial,*,recording=False,duration=0,frame_count=0):
    present = quality['present']
    rows = [(f"LIVE PREVIEW detection (downscaled): left {'OK' if present['left'] else 'MISSING'} | right {'OK' if present['right'] else 'MISSING'} | pose {'OK' if present['pose'] else 'MISSING'} | face {'OK' if present['face'] else 'MISSING'} | missing {quality['missing_landmark_percent']:.1f}%",.6,(185,220,200))]
    if recording:
        rows.append((f'Recording: {duration:.1f}s | {frame_count} frames',.65,(90,150,255)))
    if session is not None:
        summary = session.summary()['by_source'].get('live',{})
        support = summary.get('labelled_attempts',0)
        accuracy = summary.get('accuracy')
        rows.append((f"Expected: {expected or '(unlabelled; E before recording)'} | Live raw top-1: "+(f'{accuracy:.1%} ({support} labelled trials)' if accuracy is not None else 'no labelled trials'),.6,(230,230,230)))
        if expected is not None:
            current = summary.get('per_class',{}).get(expected)
            if current: rows.append((f"Class {expected} {gloss(expected)['en']}: {current['correct']}/{current['attempts']} = {current['accuracy']:.1%}",.6,(230,230,230)))
    if current_trial:
        q = current_trial.get('quality')
        if q:
            stats = ' | '.join(f"{name} {values['detection_percent']:.0f}%" for name,values in q['groups'].items() if values['detection_percent'] is not None)
            rows.append((f"FULL-RES CLIP: {q['sampled_frames']} samples -> {q['output_frames']} frames | missing {q['missing_landmark_percent']:.1f}% | "+stats,.6,(220,220,190)))
        result = current_trial.get('result')
        if result:
            predicted = result['all_top_three'][0]['label']
            rows.append((f"Expected {current_trial['expected'] or '?'} vs predicted {predicted} "+('CORRECT' if predicted==current_trial['expected'] else 'MISMATCH' if current_trial['expected'] is not None else 'UNSCORED'),.65,(100,230,255)))
        elif current_trial.get('error'):
            rows.append(('Extraction failure: '+current_trial['error'],.65,(80,150,255)))
    return rows
