"""Basic OpenCV camera check, independent of TensorFlow and MediaPipe."""
import argparse
import platform
import time
import cv2


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--camera',type=int,default=0)
    parser.add_argument('--preview',action='store_true')
    parser.add_argument('--seconds',type=float,default=3)
    args=parser.parse_args()
    cap=cv2.VideoCapture(args.camera,cv2.CAP_AVFOUNDATION if platform.system()=='Darwin' else cv2.CAP_ANY)
    count=0; failures=0
    try:
        if not cap.isOpened(): raise RuntimeError('Camera did not open; check camera permissions/index')
        print('Backend:',cap.getBackendName(),flush=True)
        deadline=time.monotonic()+max(args.seconds,1)
        while time.monotonic()<deadline:
            ok,frame=cap.read()
            if not ok or frame is None:
                failures+=1; time.sleep(.05); continue
            count+=1
            if count==1: print('First frame:',frame.shape,flush=True)
            if args.preview:
                cv2.imshow('OpenCV camera check - Q exits',frame)
                if cv2.waitKey(1)&0xff==ord('q'): break
        if not count: raise RuntimeError('Camera opened but delivered no frames')
        print(f'PASS: {count} frames, {failures} failed reads; no recordings saved',flush=True)
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__=='__main__': main()
