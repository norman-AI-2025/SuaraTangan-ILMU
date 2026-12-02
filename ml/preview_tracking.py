"""Tracked live landmarks only; recorded recognition keeps its IMAGE extractors."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import time
import math

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision
from extractor import ASSETS


class PreviewTracker:
    def __init__(self, *, face_interval_seconds=0.):
        if not math.isfinite(face_interval_seconds) or face_interval_seconds<0:
            raise ValueError('Face interval must be finite and nonnegative')
        self.stack = ExitStack()
        self.last_timestamp = -1
        self.face_interval_ms=face_interval_seconds*1000
        self.last_face_timestamp=None
        self.face_result=None
        try:
            self.detectors = []
            for name, detector, options, count in (
                # Keep detection sensitivity at .5, but reacquire sooner when
                # landmark presence/tracking becomes uncertain. Preview only;
                # the notebook-matched IMAGE extractor retains its defaults.
                ('hand', vision.HandLandmarker, vision.HandLandmarkerOptions,
                 {'num_hands': 2, 'min_hand_detection_confidence': .5,
                  'min_hand_presence_confidence': .6, 'min_tracking_confidence': .6}),
                ('pose', vision.PoseLandmarker, vision.PoseLandmarkerOptions,
                 {'num_poses': 1, 'min_pose_detection_confidence': .5,
                  'min_pose_presence_confidence': .6, 'min_tracking_confidence': .6}),
                ('face', vision.FaceLandmarker, vision.FaceLandmarkerOptions, {'num_faces': 1}),
            ):
                settings = options(base_options=mp_python.BaseOptions(model_asset_path=str(ASSETS / (name + '.task'))),
                                   running_mode=vision.RunningMode.VIDEO, **count)
                self.detectors.append(self.stack.enter_context(detector.create_from_options(settings)))
            # Independent Tasks may run together; each Task still sees ordered frames.
            self.workers = self.stack.enter_context(ThreadPoolExecutor(max_workers=3))
        except BaseException:
            self.stack.close()
            raise

    def detect(self, frame):
        timestamp = max(self.last_timestamp + 1, time.monotonic_ns() // 1_000_000)
        self.last_timestamp = timestamp
        image = mp.Image(image_format=mp.ImageFormat.SRGB,
                         data=np.ascontiguousarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)))
        refresh_face=(self.last_face_timestamp is None
                      or timestamp-self.last_face_timestamp>=self.face_interval_ms)
        pending = [(i,self.workers.submit(detector.detect_for_video, image, timestamp))
                   for i,detector in enumerate(self.detectors) if i!=2 or refresh_face]
        # Drain all Tasks even on failure, so a later frame cannot overlap one.
        results = [None,None,self.face_result]; error = None
        for index,future in pending:
            try:
                results[index]=future.result()
                if index==2:
                    self.face_result=results[index]; self.last_face_timestamp=timestamp
            except Exception as cause: error = cause
        if error is not None: raise error
        return tuple(results)

    def close(self):
        self.stack.close()
