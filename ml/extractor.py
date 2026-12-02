"""Exact cell 8 extraction, reused as features_tasks_v2 by V3 cell 26.

Adaptations: scoped detectors; in-memory webcam frames instead of file seeks.
"""
from contextlib import ExitStack
from pathlib import Path
import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision
from diagnostics import select_hands, detection_quality, extraction_report

T = 64
FACE = [1,33,133,362,263,61,291,13,14,70,300,105,334]
POSE = list(range(25))
D = 243
ASSETS = Path(__file__).resolve().parent / 'landmarker_assets'


class ExtractionError(ValueError):
    def __init__(self, message, diagnostics):
        super().__init__(message)
        self.diagnostics = diagnostics


def points(obj, ids):
    if obj is None or len(obj)==0:
        return np.zeros((len(ids),3),np.float32)
    return np.asarray([[obj[i].x,obj[i].y,obj[i].z] for i in ids],np.float32)


class Extractor:
    def __init__(self):
        self.stack = ExitStack()
        def base(name):
            return mp_python.BaseOptions(model_asset_path=str(ASSETS/(name+'.task')))
        try:
            self.hand = self.stack.enter_context(vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(base_options=base('hand'),num_hands=2)))
            self.pose_detector = self.stack.enter_context(vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=base('pose'),num_poses=1)))
            self.face_detector = self.stack.enter_context(vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=base('face'),num_faces=1)))
        except BaseException:
            self.stack.close()
            raise

    def close(self):
        self.stack.close()

    def detect(self, frame):
        image=mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)))
        return self.hand.detect(image), self.pose_detector.detect(image), self.face_detector.detect(image)

    @staticmethod
    def vector(results):
        hr,pr,fr=results
        sides=select_hands(hr)
        left=sides.get('left',(0,None))[1]; right=sides.get('right',(0,None))[1]
        pose_obj=pr.pose_landmarks[0] if pr.pose_landmarks else None
        face_obj=fr.face_landmarks[0] if fr.face_landmarks else None
        groups=[(left,range(21)),(right,range(21)),(pose_obj,POSE),(face_obj,FACE)]
        pose=points(pose_obj,POSE)
        center=(pose[11]+pose[12])/2 if pose_obj is not None else np.array([.5,.5,0]); scale=max(np.linalg.norm(pose[11,:2]-pose[12,:2]),.05) if pose_obj is not None else 1.
        arr=[]
        for obj,ids in groups:
            a=points(obj,ids); arr.append(((a-center)/scale if obj is not None else a).ravel())
        flags=[left is not None,right is not None,pose_obj is not None]
        return np.concatenate(arr+[flags]).astype(np.float32),int(any(flags[:2]))

    @staticmethod
    def finish(seq, valid):
        if not seq or valid==0: raise ValueError('No detectable hand landmarks')
        a=np.asarray(seq)
        return a[np.linspace(0,len(a)-1,T).round().astype(int)]

    def _extract(self, total, read, with_diagnostics):
        targets=np.unique(np.linspace(0,total-1,min(T,total)).round().astype(int)) if total>0 else []
        seq=[]; valid=0; qualities=[]; successful=[]
        for idx in targets:
            frame=read(int(idx))
            if frame is None: continue
            results=self.detect(frame)
            a,detected=self.vector(results)
            seq.append(a); valid+=detected; successful.append(idx)
            if with_diagnostics: qualities.append(detection_quality(results))
        resampled=np.linspace(0,len(seq)-1,T).round().astype(int) if seq and valid else []
        report=extraction_report(qualities,total=total,targets=targets,successful=successful,resampled=resampled) if with_diagnostics else None
        if total<=0 or not seq or valid==0:
            message='Unreadable clip' if total<=0 else 'No detectable hand landmarks'
            raise ExtractionError(message,report)
        cache=self.finish(seq,valid)
        return (cache,report) if with_diagnostics else cache

    def extract_frames(self, frames, *, with_diagnostics=False):
        return self._extract(len(frames),frames.__getitem__,with_diagnostics)

    def extract_video(self, path, *, with_diagnostics=False):
        cap=cv2.VideoCapture(str(path)); total=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        def read(idx):
            cap.set(cv2.CAP_PROP_POS_FRAMES,idx); ok,frame=cap.read()
            return frame if ok else None
        try:
            return self._extract(total,read,with_diagnostics)
        finally: cap.release()


def draw_landmarks(frame, results):
    """Draw only on display copies, never on inference input."""
    height,width=frame.shape[:2]
    for groups in (results[0].hand_landmarks,results[1].pose_landmarks,results[2].face_landmarks):
        for group in groups:
            for point in group:
                if 0<=point.x<=1 and 0<=point.y<=1:
                    cv2.circle(frame,(int(point.x*width),int(point.y*height)),2,(60,230,90),-1)
