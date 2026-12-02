"""Heuristic clip boundaries only; never synthesizes model predictions.

Thresholds are capture settings, not training preprocessing or calibrated BIM
boundaries. Keep exact notebook extraction for each resulting raw-frame clip.
"""
import numpy as np


def hand_positions(result):
    sides={}
    for landmarks,categories in zip(result.hand_landmarks,result.handedness):
        if not categories: continue
        category=categories[0]; side=category.category_name.lower()
        if side in ('left','right') and (side not in sides or category.score>sides[side][0]):
            sides[side]=(category.score,np.asarray([(p.x,p.y) for p in landmarks]))
    return {side:item[1] for side,item in sides.items()}


class AutoCapture:
    def __init__(self, *, settle_seconds=.8, min_seconds=1.2,
                 absence_seconds=.4, motion_threshold=.12):
        self.settle_seconds=settle_seconds
        self.min_seconds=min_seconds
        self.absence_seconds=absence_seconds
        self.motion_threshold=motion_threshold
        self.reset()

    def reset(self):
        self.state='ready'
        self.previous={}
        self.previous_time=None
        self.started=None
        self.last_motion=None
        self.absent_since=None
        self.moving_since=None
        self.completed=None

    def finish(self, now):
        self.state='waiting'
        self.completed=now
        self.moving_since=None

    def update(self, positions, now):
        """Return start/stop/None. Positions are preview-only, never model features."""
        present=bool(positions)
        moving=False
        if present and self.previous_time is not None:
            dt=max(now-self.previous_time,1e-3)
            common=set(positions)&set(self.previous)
            moving=any(float(np.sqrt(np.mean((positions[s]-self.previous[s])**2)))/dt>self.motion_threshold for s in common)
            moving=moving or bool(set(positions)-set(self.previous))
        self.previous=positions
        self.previous_time=now
        if present:
            self.absent_since=None
        elif self.absent_since is None:
            self.absent_since=now
        if self.state=='waiting':
            # A held pose never generates a second prediction. Rearm after hand
            # withdrawal, or deliberate new movement sustained beyond cooldown.
            if not present and now-self.absent_since>=self.absence_seconds:
                self.state='ready'
            elif present and moving and now-self.completed>=1.:
                if self.moving_since is None: self.moving_since=now
                if now-self.moving_since>=.25: self.state='ready'
            else:
                self.moving_since=None
        if self.state=='ready' and present:
            self.state='recording'
            self.started=self.last_motion=now
            return 'start'
        if self.state=='recording':
            if moving: self.last_motion=now
            left=not present and now-self.absent_since>=self.absence_seconds
            settled=present and now-self.started>=self.min_seconds and now-self.last_motion>=self.settle_seconds
            if left or settled:
                self.finish(now)
                return 'stop'
        return None
