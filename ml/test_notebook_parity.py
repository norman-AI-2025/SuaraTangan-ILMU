"""Compare port against original cell 8 using deterministic detector test fixtures.

No model or sign predictions are mocked. Fixture tests establish arithmetic and
sampling parity, not MediaPipe accuracy or original dataset-cache parity.
"""
import argparse
import ast
import hashlib
import json
from dataclasses import asdict
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import patch
import cv2
import mediapipe as mp
import numpy as np
from extractor import Extractor, T, FACE, POSE, ASSETS
from deployment import inference_features


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('notebook',type=Path)
    args=parser.parse_args()
    blob=args.notebook.read_bytes()
    assert hashlib.sha256(blob).hexdigest()=='356fd564a16c03b58009e03eb90904a00fa6effdc5fa134f6a3fb66d85fe07d3', 'Notebook differs from inspected source'
    notebook=json.loads(blob)
    source=''.join(notebook['cells'][8]['source'])
    definitions=[n for n in ast.parse(source).body if isinstance(n,ast.FunctionDef) and n.name in ('points','extract')]
    # Arithmetic fixtures deliberately cover absent groups, competing handedness
    # scores, shoulder-scale floor, fallback center and rejected empty clips.
    def landmarks(count,offset=0):
        return [NS(x=.1+i*.001+offset,y=.2+i*.002,z=.01*i) for i in range(count)]
    def results(index):
        left=landmarks(21,index*.001)
        right=landmarks(21,.2)
        hand=NS(hand_landmarks=[right,left,right],handedness=[
            [NS(category_name='Left',score=.1)],
            [NS(category_name='Left',score=.9)],
            [NS(category_name='Right',score=.8)]])
        if index%3==0: hand=NS(hand_landmarks=[],handedness=[])
        pose=NS(pose_landmarks=[landmarks(33)] if index%4 else [])
        if pose.pose_landmarks and index%2:
            pose.pose_landmarks[0][12].x=.8  # Exercise non-floored shoulder scale too.
        face=NS(face_landmarks=[landmarks(478)] if index%5 else [])
        return hand,pose,face
    class Detector:
        def __init__(self,which): self.which=which
        def detect(self,image): return results(int(image.numpy_view()[0,0,0]))[self.which]
    class Capture:
        def __init__(self,frames): self.frames=frames; self.idx=0
        def get(self,key): return len(self.frames)
        def set(self,key,value): self.idx=value
        def read(self):
            frame=self.frames[self.idx]
            return frame is not None,frame
        def release(self): pass
    namespace={'np':np,'cv2':cv2,'mp':mp,'T':T,'FACE':FACE,'POSE':POSE,
               'hand':Detector(0),'pose_detector':Detector(1),'face_detector':Detector(2)}
    exec(compile(ast.Module(body=definitions,type_ignores=[]),'notebook-cell-8','exec'),namespace)
    extractor=Extractor.__new__(Extractor)
    extractor.hand=namespace['hand']; extractor.pose_detector=namespace['pose_detector']; extractor.face_detector=namespace['face_detector']
    for length in (1,7,63,64,65,129):
        frames=[np.full((4,4,3),(i%249)+1,np.uint8) for i in range(length)]
        with patch.object(cv2,'VideoCapture',side_effect=lambda _:Capture(frames)):
            expected=namespace['extract']('fixture')
            actual=extractor.extract_video('fixture')
        np.testing.assert_array_equal(actual,expected)
        np.testing.assert_array_equal(extractor.extract_frames(frames),expected)
        measured,report=extractor.extract_frames(frames,with_diagnostics=True)
        np.testing.assert_array_equal(measured,expected)
        assert report['output_frames']==64 and report['input_frames']==length
    frames=[np.full((4,4,3),i+1,np.uint8) if i%7 else None for i in range(100)]
    with patch.object(cv2,'VideoCapture',side_effect=lambda _:Capture(frames)):
        np.testing.assert_array_equal(extractor.extract_video('fixture'),namespace['extract']('fixture'))
    for frames in ([],[np.zeros((4,4,3),np.uint8)]):
        for operation in (lambda:extractor.extract_frames(frames),):
            try: operation()
            except ValueError: pass
            else: raise AssertionError('Invalid fixture not rejected')
    tree=ast.parse(''.join(notebook['cells'][28]['source']))
    names=('v2_presence','v2_features','v3_features')
    original={n.name:ast.dump(n,include_attributes=False) for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names}
    exported=ast.parse(Path(inference_features.__file__).read_text())
    assert original=={n.name:ast.dump(n,include_attributes=False) for n in exported.body if isinstance(n,ast.FunctionDef) and n.name in names}
    # Compare the actual constructor option objects against the original code,
    # including implicit defaults, without loading extra detectors or training.
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision
    class ScopedDetector:
        def __enter__(self): return self
        def __exit__(self,*args): pass
    captured=[]
    def capture(options):
        captured.append(asdict(options))
        return ScopedDetector()
    init=[n for n in ast.parse(source).body if
          (isinstance(n,ast.FunctionDef) and n.name=='base') or
          (isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in ('hand','pose_detector','face_detector') for t in n.targets))]
    with patch.object(vision.HandLandmarker,'create_from_options',side_effect=capture), \
         patch.object(vision.PoseLandmarker,'create_from_options',side_effect=capture), \
         patch.object(vision.FaceLandmarker,'create_from_options',side_effect=capture):
        exec(compile(ast.Module(body=init,type_ignores=[]),'notebook-options','exec'),
             {'vision':vision,'mp_python':mp_python,'ASSETS':ASSETS})
        original_options=captured.copy(); captured.clear()
        scoped=Extractor(); scoped.close()
        assert original_options==captured, 'MediaPipe constructor options differ from notebook'
    print('PASS: notebook vs port bit-identical for short/64/long sequences, missing groups, hand selection, shoulder floor, file sampling and skipped reads')
    print('PASS: exported V3 feature functions AST-identical to notebook cell 28')
    print('PASS: diagnostic instrumentation preserves tensors; MediaPipe constructor options/defaults match cell 8')


if __name__=='__main__': main()
