"""Editable proposals separate from raw model predictions and diagnostic scores."""
from dataclasses import dataclass
from diagnostics import canonical_label
from sequence_recorder import compose_recorded_words
from sentence_engine import SentenceCandidate


@dataclass
class ReviewWord:
    clip: int
    label: str | None
    needs_review: bool
    reviewed: bool = False
    corrected: bool = False


class SequenceReview:
    def __init__(self, outcomes, *, incomplete=False):
        self.outcomes = outcomes
        self.incomplete = incomplete
        self.entries = []
        for item in outcomes:
            result = item.get('result')
            top = result['all_top_three'][0] if result else None
            label = top['label'] if top and int(top['label']) < 40 else None
            needs_review = not result or label is None or result['low_confidence']
            self.entries.append(ReviewWord(item['clip'], label, needs_review))
        self.selected = 0; self.candidate = None; self.confirmed = False
        self.edits = []

    def invalidate(self):
        self.candidate = None; self.confirmed = False

    def select(self, delta):
        self.selected = min(max(0,self.selected+delta),max(0,len(self.entries)-1))

    def correct(self, label):
        label = canonical_label(label, words_only=True)
        if not self.entries: raise ValueError('No word selected')
        entry = self.entries[self.selected]
        self.edits.append({'action':'correct','clip':entry.clip,'from':entry.label,'to':label})
        entry.label = label; entry.corrected = True; entry.reviewed = True
        self.invalidate()

    def acknowledge(self):
        if not self.entries: raise ValueError('No word selected')
        entry = self.entries[self.selected]
        if entry.label is None: raise ValueError('Correct or explicitly delete this unreadable/fixed-sentence segment first')
        entry.reviewed = True
        self.edits.append({'action':'review','clip':entry.clip})
        self.invalidate()

    def remove(self):
        if not self.entries: return
        entry = self.entries.pop(self.selected)
        self.edits.append({'action':'remove','clip':entry.clip})
        self.selected = min(self.selected,max(0,len(self.entries)-1)); self.invalidate()

    def move(self, delta):
        target = self.selected+delta
        if 0 <= target < len(self.entries):
            self.entries[self.selected],self.entries[target] = self.entries[target],self.entries[self.selected]
            self.selected = target
            self.edits.append({'action':'reorder','clips':[e.clip for e in self.entries]})
            self.invalidate()

    def generate(self):
        self.confirmed = False
        if self.incomplete:
            self.candidate = SentenceCandidate('clarification',clarification='Recording may be incomplete. Re-record before confirming a medical meaning.')
        elif any(entry.label is None for entry in self.entries):
            self.candidate = SentenceCandidate('clarification',clarification='Correct or explicitly remove every unreadable/fixed-sentence segment; none are silently omitted.')
        else:
            self.candidate = compose_recorded_words([int(entry.label) for entry in self.entries],
                                                    uncertain=any(entry.needs_review and not entry.reviewed for entry in self.entries))
        return self.candidate

    def confirm(self):
        if any(entry.needs_review and not entry.reviewed for entry in self.entries):
            raise ValueError('Review flagged words individually with A, correct with X, or explicitly delete with D')
        if not self.candidate or self.candidate.status != 'candidate':
            raise ValueError('Generate a supported candidate and review both languages first')
        self.confirmed = True

    def metadata(self):
        return {'words':[{'clip':e.clip,'label':e.label,'reviewed':e.reviewed,'corrected':e.corrected} for e in self.entries],
                'edits':self.edits.copy(),'confirmed':self.confirmed}
