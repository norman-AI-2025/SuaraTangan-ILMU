"""Preview-only motion measurements. These never become model input features."""
from dataclasses import dataclass, replace
from collections import deque
import math

import numpy as np
from diagnostics import select_hands

# All 21 landmarks participate, with separate palm/finger groups so fingertip
# movement is not diluted by a still wrist or the other hand.
REGIONS = ([0,5,9,13,17], range(1,5), range(5,9), range(9,13), range(13,17), range(17,21))


def resting_hands(results):
    """Conservative lower-torso rest zone; this is not BIM recognition."""
    hands,pose,_=results
    if not pose.pose_landmarks: return ()
    points=pose.pose_landmarks[0]
    anchors=[points[i] for i in (11,12)]
    if any(float(getattr(p,'visibility',1) or 0)<.5 for p in anchors): return ()
    shoulders=np.mean([p.y for p in anchors])
    width=math.hypot(anchors[0].x-anchors[1].x, anchors[0].y-anchors[1].y)
    if width<.05: return ()
    hips=[points[i] for i in (23,24)]
    hip_y=np.mean([p.y for p in hips])
    # Seated camera framing often excludes the hips. A shoulder-scaled lower
    # torso estimate still identifies lowered hands without requiring them.
    visible_hips=all(float(getattr(p,'visibility',1) or 0)>=.5 for p in hips)
    lower_torso=(shoulders+.65*(hip_y-shoulders) if visible_hips and hip_y-shoulders>=.15
                 else shoulders+.9*width)
    return tuple(side for side,(_,hand) in select_hands(hands).items()
                 if np.mean([hand[i].y for i in REGIONS[0]])>=lower_torso)


def body_relative_hands(results):
    hands, pose, _ = results
    if not pose.pose_landmarks:
        return {}, 'Pose unavailable: hold upper body and hands in view; inactivity timer suspended'
    p = pose.pose_landmarks[0]
    shoulders = p[11:13]
    if any(float(getattr(point, 'visibility', 1) or 0) < .5 for point in shoulders):
        return {}, 'Shoulder tracking unreliable; inactivity timer suspended'
    center = np.mean([[point.x, point.y] for point in shoulders], axis=0)
    scale = float(np.linalg.norm([shoulders[0].x-shoulders[1].x, shoulders[0].y-shoulders[1].y]))
    if scale < .05:
        return {}, 'Shoulder scale too small for reliable motion measurement'
    sides = select_hands(hands)
    if not sides:
        return {}, 'Hands not detected; inactivity timer suspended (hold hands visible to finish)'
    return {side: (np.asarray([[p.x,p.y] for p in points])-center)/scale
            for side, (_, points) in sides.items()}, ''


@dataclass(frozen=True)
class MotionObservation:
    reliable: bool
    moving: bool = False
    magnitude: float = 0.
    dt: float = 0.
    hands: tuple = ()
    warning: str = ''
    hands_absent: bool = False
    resting: bool = False


class MotionTracker:
    def __init__(self, threshold=.12, smoothing_seconds=.15, deadband=.002, max_gap=.5):
        if (not all(math.isfinite(v) for v in (threshold,smoothing_seconds,deadband,max_gap))
                or threshold <= 0 or smoothing_seconds < 0 or deadband < 0 or max_gap <= 0):
            raise ValueError('Invalid motion settings')
        self.threshold = threshold
        self.smoothing_seconds = smoothing_seconds
        self.deadband = deadband
        self.max_gap = max_gap
        self.previous = {}
        self.previous_time = None
        self.magnitude = 0.
        self.history=deque()
        self.pose_frame=None
        self.pose_fallback=False
        self.last_observed_time=None

    def observe(self, results, now):
        frame_dt=now-self.last_observed_time if self.last_observed_time is not None else 0.
        self.last_observed_time=now
        positions, warning = body_relative_hands(results)
        if positions:
            if self.pose_fallback:
                # Reacquire the body coordinate system without treating its
                # changed origin/scale as a hand movement.
                self.previous={}; self.previous_time=None
                self.history.clear(); self.magnitude=0.
            shoulders=results[1].pose_landmarks[0][11:13]
            self.pose_frame=(np.mean([[p.x,p.y] for p in shoulders],axis=0),
                             float(np.linalg.norm([shoulders[0].x-shoulders[1].x,shoulders[0].y-shoulders[1].y])))
            self.pose_fallback=False
        elif warning.startswith(('Pose','Shoulder')):
            # Visible hand landmarks can establish motion/stillness without
            # shoulders. Freeze the last body reference, or use a fixed image
            # reference until a pose is available. This is preview-only.
            center,scale=self.pose_frame if self.pose_frame is not None else (np.array([.5,.5]),.4)
            positions={side:(np.asarray([[p.x,p.y] for p in points])-center)/scale
                       for side,(_,points) in select_hands(results[0]).items()}
            warning='' if positions else warning
            self.pose_fallback=bool(positions)
        observation=self.update(positions, now, warning=warning, resting_sides=resting_hands(results))
        if not results[0].hand_landmarks:
            # A completed detector result with no hands is distinct from bad
            # pose tracking or a camera gap. Recorder applies absence debounce.
            return replace(observation,hands_absent=0<frame_dt<=self.max_gap,
                           dt=frame_dt if 0<frame_dt<=self.max_gap else 0.,
                           warning='No hands detected')
        return observation

    def update(self, positions, now, *, warning='', resting_sides=()):
        if not positions or warning:
            self.previous = {}; self.previous_time = None; self.magnitude = 0.
            self.history.clear()
            return MotionObservation(False, warning=warning or 'Hand tracking unavailable; inactivity timer suspended')
        sides = tuple(sorted(positions))
        dt = now-self.previous_time if self.previous_time is not None else 0.
        comparable = bool(set(positions)&set(self.previous)) and 0 < dt <= self.max_gap
        if not comparable:
            self.previous = {s: np.asarray(p).copy() for s,p in positions.items()}
            self.previous_time = now; self.magnitude = 0.
            self.history.clear(); self.history.append((now,self.previous))
            return MotionObservation(False, hands=sides, warning='Acquiring stable hand tracking; inactivity timer suspended')
        speeds = []
        # Net displacement over a short time window suppresses the positive
        # speed bias from frame-to-frame detector jitter while retaining fingers.
        while len(self.history)>1 and self.history[1][0]<=now-.2:
            self.history.popleft()
        for side in sides:
            available=[(t,p[side]) for t,p in self.history if side in p]
            if not available: continue
            eligible=[item for item in available if now-item[0]>=.08] or available[:1]
            # Several lags avoid cancelling a repetitive sign whose period
            # happens to equal the window length.
            references={min(eligible,key=lambda item:abs(now-item[0]-lag))[0] for lag in (.08,.14,.2)}
            for sample_time,sample in eligible:
                if sample_time not in references: continue
                delta = positions[side]-sample
                interval=max(now-sample_time,1e-6)
                if side in resting_sides:
                    # Small whole-hand shifts at the lap/waist are normal at
                    # rest. Keep finger articulation sensitive, and retain
                    # larger deliberate movements even in this lower zone.
                    palm_shift=np.mean(delta[REGIONS[0]],axis=0)
                    speeds.append(max(0.,float(np.linalg.norm(palm_shift))-self.deadband)/interval/3.)
                    delta=delta-palm_shift
                for region in REGIONS:
                    displacement = float(np.sqrt(np.mean(np.sum(delta[list(region)]**2, axis=-1))))
                    speeds.append(max(0., displacement-self.deadband)/interval)
        raw = max(speeds)
        alpha = 1. if self.smoothing_seconds == 0 else -math.expm1(-dt/self.smoothing_seconds)
        self.magnitude += alpha*(raw-self.magnitude)
        self.previous = {s: np.asarray(p).copy() for s,p in positions.items()}
        self.previous_time = now
        self.history.append((now,self.previous))
        moving=self.magnitude >= self.threshold
        return MotionObservation(True, moving, self.magnitude, dt, sides,
                                 resting=not moving and set(sides).issubset(resting_sides))
