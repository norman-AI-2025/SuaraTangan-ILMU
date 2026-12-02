"""Shared pause timer and RAM-only full-session recording for isolated V3 clips."""
from bisect import bisect_left, bisect_right
from dataclasses import asdict, dataclass, replace
from enum import Enum
import cv2
import numpy as np
from sentence_engine import SentenceCandidate, generate_sentence


class RecordingState(str, Enum):
    IDLE = 'IDLE'
    COUNTDOWN = 'COUNTDOWN'
    RECORDING = 'RECORDING'
    HAND_MOVEMENT_DETECTED = 'HAND_MOVEMENT_DETECTED'
    INACTIVITY_DETECTED = 'INACTIVITY_DETECTED'
    WORD_BOUNDARY_MARKED = 'WORD_BOUNDARY_MARKED'
    WAITING_FOR_NEXT_WORD = 'WAITING_FOR_NEXT_WORD'
    RECORDING_COMPLETED = 'RECORDING_COMPLETED'
    ML_PROCESSING = 'ML_PROCESSING'
    RESULTS_DISPLAYED = 'RESULTS_DISPLAYED'


class RamClip:
    """Lossless full-resolution frames, never written to a file."""
    def __init__(self):
        self.frames = []
        self.nbytes = 0

    def __len__(self): return len(self.frames)

    def __getitem__(self, index):
        frame = cv2.imdecode(self.frames[index], cv2.IMREAD_COLOR)
        if frame is None: raise ValueError('Unable to decode RAM frame')
        return frame

    def append(self, frame, remaining_bytes):
        ok, encoded = cv2.imencode('.png', frame, [cv2.IMWRITE_PNG_COMPRESSION,1])
        if not ok: raise ValueError('Unable to encode RAM frame')
        if encoded.nbytes > remaining_bytes: return False
        self.frames.append(encoded); self.nbytes += encoded.nbytes
        return True


class RamClipView:
    def __init__(self, recording, start, stop):
        self.recording = recording
        self.start = start
        self.stop = stop

    def __len__(self): return self.stop-self.start

    def __getitem__(self, index):
        if not 0 <= index < len(self): raise IndexError(index)
        return self.recording[self.start+index]


@dataclass(frozen=True)
class Boundary:
    start_index: int
    stop_index: int
    start_seconds: float
    end_seconds: float
    marked_seconds: float
    inactivity_started_seconds: float | None
    trigger: str


class SequenceRecorder:
    def __init__(self, now, *, countdown_seconds=3., word_pause=2., finish_pause=5.,
                 min_sign_seconds=.6, min_recording_seconds=1., max_recording_seconds=300.,
                 leading_seconds=.3, trailing_seconds=.6, static_hold_seconds=.6,
                 motion_start_seconds=.12, tracking_grace_seconds=.75, memory_mb=512,
                 max_clips=12, manual=False):
        numbers = (word_pause, finish_pause, min_sign_seconds, min_recording_seconds,
                   max_recording_seconds, static_hold_seconds, motion_start_seconds,
                   tracking_grace_seconds, memory_mb)
        if any(not np.isfinite(v) or v <= 0 for v in numbers):
            raise ValueError('Recording settings must be finite and positive')
        if any(not np.isfinite(v) or v < 0 for v in (countdown_seconds, leading_seconds, trailing_seconds)):
            raise ValueError('Countdown and padding must be finite and nonnegative')
        if finish_pause <= word_pause:
            raise ValueError('Recording termination pause must exceed word separation pause')
        if max_recording_seconds < min_recording_seconds:
            raise ValueError('Maximum recording duration must be at least the minimum')
        self.countdown_until = now+countdown_seconds
        self.state = RecordingState.COUNTDOWN if countdown_seconds else RecordingState.RECORDING
        self.word_pause = word_pause; self.finish_pause = finish_pause
        self.min_sign_seconds = min_sign_seconds
        self.min_recording_seconds = min_recording_seconds; self.max_recording_seconds = max_recording_seconds
        self.leading_seconds = leading_seconds; self.trailing_seconds = trailing_seconds
        self.static_hold_seconds = static_hold_seconds; self.motion_start_seconds = motion_start_seconds
        self.tracking_grace_seconds = tracking_grace_seconds
        self.limit = memory_mb*1024**2; self.max_clips = max_clips; self.manual = manual
        self.recording = RamClip(); self.timestamps = []; self.boundaries = []; self.clips = []
        self.started = None; self.last_update = None; self.reason = None; self.incomplete = False
        self.inactivity = 0.; self.inactivity_started = None
        self.active_start = None; self.present_since = None; self.moving_since = None
        self.last_reliable = None; self.required_hands = set(); self.warning = ''
        self.motion = None; self.history = [RecordingState.IDLE.value,self.state.value]
        self.absent_since=None; self.absence_counted=0.
        self.absence_grace_seconds=min(.3,self.word_pause)

    @property
    def nbytes(self): return self.recording.nbytes

    def transition(self, state):
        self.state = state
        if self.history[-1] != state.value: self.history.append(state.value)

    def duration(self, now): return max(0., now-self.started) if self.started is not None else 0.

    def _begin_word(self, now, onset):
        first = self.boundaries[-1].stop_index if self.boundaries else 0
        self.active_start = max(first, bisect_left(self.timestamps, onset-self.leading_seconds))
        self.required_hands = set(self.motion.hands)
        self.transition(RecordingState.HAND_MOVEMENT_DETECTED)

    def _mark_word(self, now, trigger):
        if self.active_start is None: return
        start = self.active_start
        # Keep the held handshape after movement, but remove the rest of the pause.
        end_time = now if self.inactivity_started is None else min(now, max(
            self.inactivity_started+self.trailing_seconds,
            self.timestamps[start]+self.min_sign_seconds))
        stop = bisect_right(self.timestamps, end_time)
        if stop <= start or self.timestamps[stop-1]-self.timestamps[start]+1e-8 < self.min_sign_seconds:
            return
        origin = self.started
        self.boundaries.append(Boundary(start, stop, self.timestamps[start]-origin,
                                        self.timestamps[stop-1]-origin, now-origin,
                                        self.inactivity_started-origin if self.inactivity_started is not None else None,
                                        trigger))
        self.clips.append(RamClipView(self.recording, start, stop))
        self.active_start = None
        self.transition(RecordingState.WORD_BOUNDARY_MARKED)
        # Deliberately do NOT reset inactivity or inactivity_started here.

    def stop(self, reason='Stopped manually', *, incomplete=False):
        if self.reason is None:
            if self.timestamps: self._mark_word(self.timestamps[-1], 'manual' if not incomplete else 'limit')
            self.reason = reason; self.incomplete = incomplete
            self.transition(RecordingState.RECORDING_COMPLETED)
        return self.clips

    def metadata(self):
        origin = self.started or 0.
        return {'state': self.state.value, 'state_history': self.history.copy(), 'reason': self.reason,
                'incomplete': self.incomplete, 'frame_count': len(self.timestamps),
                'duration_seconds': self.timestamps[-1]-origin if self.timestamps else 0.,
                'timestamps_seconds': [t-origin for t in self.timestamps],
                'boundaries': [asdict(b) for b in self.boundaries],
                'settings': {'word_pause': self.word_pause, 'finish_pause': self.finish_pause,
                             'leading_seconds': self.leading_seconds, 'trailing_seconds': self.trailing_seconds}}

    def update(self, frame, motion, now):
        """Return True exactly when complete; same reliable inactivity for both limits."""
        if self.reason is not None: return True
        self.motion = motion
        if now < self.countdown_until:
            self.transition(RecordingState.COUNTDOWN)
            return False
        if self.started is None:
            self.started = now
            self.transition(RecordingState.RECORDING)
        if not self.recording.append(frame, self.limit-self.nbytes):
            self.stop('RAM limit reached; recording is incomplete', incomplete=True)
            return True
        self.timestamps.append(now)
        dt = now-self.last_update if self.last_update is not None else 0.
        if dt < 0: raise ValueError('Recording timestamps must be monotonic')
        self.last_update = now
        if self.duration(now) >= self.max_recording_seconds:
            self.stop('Maximum recording duration limit reached; recording may be incomplete', incomplete=True)
            return True
        if len(self.clips) >= self.max_clips:
            self.stop('Word count limit reached; recording may be incomplete', incomplete=True)
            return True
        if motion.hands_absent:
            if self.active_start is None and not self.clips:
                self.warning='Waiting for a sign; no hands detected'
                return False
            if self.absent_since is None:
                self.absent_since=now; self.absence_counted=0.
            absence=now-self.absent_since
            if absence+1e-8<self.absence_grace_seconds:
                self.warning='Checking brief hand detection loss...'
                return False
            # Credit the debounced interval from its original onset. Thus the
            # grace period does not add extra time to the shared 2s/5s timer.
            self.inactivity+=max(0.,absence-self.absence_counted)
            self.absence_counted=absence
            if self.inactivity_started is None: self.inactivity_started=self.absent_since
            motion=replace(motion,reliable=True,moving=False,dt=0.,warning='')
        else:
            self.absent_since=None; self.absence_counted=0.
        # Visible still hands and confirmed no-hand observations share the
        # same inactivity path. Pose failures/camera gaps remain unknown.
        reliable = motion.reliable
        if not reliable:
            self.warning = motion.warning or 'A tracked hand was lost; inactivity timer suspended'
            self.moving_since = None; self.present_since = None
            # Short failures freeze the timer. Longer failures invalidate the pause.
            if self.last_reliable is None or now-self.last_reliable > self.tracking_grace_seconds:
                self.inactivity = 0.; self.inactivity_started = None
            return False
        recovering = bool(self.warning)
        self.warning = ''; self.last_reliable = now
        if self.present_since is None: self.present_since = now
        if motion.moving:
            if self.moving_since is None: self.moving_since = now
            # A one-frame spike freezes rather than resets the existing pause.
            if now-self.moving_since+1e-8 >= self.motion_start_seconds:
                self.inactivity = 0.; self.inactivity_started = None
                if self.active_start is None: self._begin_word(now, self.moving_since)
                if self.active_start is not None:
                    self.required_hands.update(motion.hands)
                    self.transition(RecordingState.HAND_MOVEMENT_DETECTED)
        else:
            self.moving_since = None
            # Stillness starts the pause immediately, even while an initial
            # static handshape is waiting to qualify as a sign.
            if self.inactivity_started is None:
                self.inactivity_started = now
            elif not recovering:
                self.inactivity += min(dt, motion.dt)
            if motion.resting and self.active_start is None and not self.clips:
                # A later raised static sign must start at its presentation,
                # rather than include the time spent resting before it.
                self.present_since=None
            if (not motion.resting and self.active_start is None and not self.clips
                    and now-self.present_since+1e-8 >= self.static_hold_seconds):
                # An intentionally presented static first sign is eligible after a
                # sustained visible hold. It cannot distinguish an idle handshape.
                self._begin_word(now, self.present_since)
            if self.active_start is not None or self.clips:
                if self.active_start is not None:
                    self.transition(RecordingState.INACTIVITY_DETECTED)
                    if self.inactivity+1e-8 >= self.word_pause:
                        self._mark_word(now, 'word pause')
                elif self.state != RecordingState.WORD_BOUNDARY_MARKED:
                    self.transition(RecordingState.WAITING_FOR_NEXT_WORD)
                else:
                    self.transition(RecordingState.WAITING_FOR_NEXT_WORD)
                if (not self.manual and self.clips and self.inactivity+1e-8 >= self.finish_pause
                        and self.duration(now) >= self.min_recording_seconds):
                    self.stop(f'Stopped after {self.finish_pause:g} seconds of reliable hand inactivity')
                    return True
        return False


def compose_recorded_words(word_ids, *, uncertain=False):
    candidate = generate_sentence(word_ids)
    if uncertain and candidate.status == 'candidate':
        candidate = replace(candidate, clarification='LOW CONFIDENCE: review every flagged word before confirming this candidate.')
    return candidate


def recording_draft(outcomes, *, incomplete=False):
    if incomplete:
        return SentenceCandidate('clarification', clarification='Recording hit a safety limit and may be incomplete. Review or record again.')
    if not outcomes:
        return SentenceCandidate('clarification', clarification='No valid word segments captured. Record again with hands visible.')
    if any('error' in item for item in outcomes):
        return SentenceCandidate('clarification', clarification='A clip is unreadable. Correct or explicitly remove it before composing.')
    labels = [int(item['result'].get('all_top_three', item['result']['top_three'])[0]['label']) for item in outcomes]
    if any(label >= 40 for label in labels):
        return SentenceCandidate('clarification', clarification='A fixed sentence was predicted. Review it separately or correct the segment to an individual word.')
    return compose_recorded_words(labels, uncertain=any(item['result']['low_confidence'] for item in outcomes))


class SingleRecorder(SequenceRecorder):
    """Fixed-duration diagnostic clip or manual isolated-word fallback; no splitting."""
    def __init__(self, now, *, seconds=3., **kwargs):
        super().__init__(now, **kwargs)
        self.seconds = seconds

    def stop(self, reason='Stopped manually', *, incomplete=False):
        if self.reason is None:
            if self.timestamps:
                self.boundaries.append(Boundary(0,len(self.timestamps),0.,self.timestamps[-1]-self.started,
                                                self.timestamps[-1]-self.started,None,'single clip'))
                self.clips.append(RamClipView(self.recording,0,len(self.timestamps)))
            self.reason=reason; self.incomplete=incomplete
            self.transition(RecordingState.RECORDING_COMPLETED)
        return self.clips

    def update(self, frame, motion, now):
        if self.reason is not None: return True
        self.motion = motion
        if now < self.countdown_until: return False
        if self.started is None:
            self.started = now; self.transition(RecordingState.RECORDING)
        if not self.recording.append(frame,self.limit-self.nbytes):
            self.stop('RAM limit reached; recording is incomplete',incomplete=True)
            return True
        self.timestamps.append(now)
        self.active_start = 0
        if self.duration(now) >= self.max_recording_seconds:
            self.stop('Maximum recording duration limit reached',incomplete=True)
            return True
        if not self.manual and self.duration(now) >= self.seconds:
            self.stop('Fixed-duration diagnostic capture completed')
            return True
        return False


class WordRecorder(SequenceRecorder):
    """Next word: capture one isolated sign, then latch its result for review."""
    def __init__(self, now, **kwargs):
        super().__init__(now,**kwargs)
        self.armed=False
        self.waiting_movement_since=None
        if now>=self.countdown_until: self.transition(RecordingState.IDLE)

    def update(self, frame, motion, now):
        if self.reason is not None: return True
        if not self.armed:
            self.motion=motion
            self.warning=motion.warning if not motion.reliable else ''
            if now<self.countdown_until: return False
            self.transition(RecordingState.IDLE)
            # While waiting, retain only a short lossless leading buffer. Idle
            # hands must not trigger inference or fill a complete session buffer.
            lead=RamClip()
            if not lead.append(frame,self.limit):
                self.warning='Frame exceeds RAM limit; increase --max-memory-mb'
                return False
            self.recording.frames.extend(lead.frames)
            self.recording.nbytes+=lead.nbytes
            self.timestamps.append(now)
            earliest=now-self.leading_seconds-self.motion_start_seconds
            while len(self.timestamps)>1 and (self.timestamps[0]<earliest or self.nbytes>self.limit):
                self.recording.nbytes-=self.recording.frames.pop(0).nbytes
                self.timestamps.pop(0)
            if not motion.reliable or not motion.moving:
                self.waiting_movement_since=None
                return False
            if self.waiting_movement_since is None: self.waiting_movement_since=now
            if now-self.waiting_movement_since+1e-8<self.motion_start_seconds: return False
            self.armed=True
            self.started=self.timestamps[0]
            self.last_update=now
            self.moving_since=self.waiting_movement_since
            self._begin_word(now,self.waiting_movement_since)
            return False
        completed=super().update(frame,motion,now)
        if not completed and self.clips and not self.manual:
            self.stop('Single word captured after word pause')
            return True
        return completed
