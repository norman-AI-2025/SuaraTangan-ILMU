"""Framing geometry fixtures, not signing or clinical accuracy measurements."""
import unittest
from types import SimpleNamespace as NS
import numpy as np
from positioning import correctly_framed, draw_positioning_guide


def framed():
    def point(x,y): return NS(x=x,y=y,z=0.,visibility=.95)
    hands=NS(hand_landmarks=[[point(x,.60) for _ in range(21)] for x in (.35,.65)],
             handedness=[[NS(category_name=side,score=.95)] for side in ('Left','Right')])
    pose=[point(.5,.5) for _ in range(33)]
    for i,x,y in ((11,.35,.43),(12,.65,.43),(13,.28,.62),(14,.72,.62),(15,.35,.60),(16,.65,.60)):
        pose[i]=point(x,y)
    face=[point(.5+.08*np.cos(t),.23+.13*np.sin(t)) for t in np.linspace(0,2*np.pi,478)]
    return hands,NS(pose_landmarks=[pose]),NS(face_landmarks=[face])


class PositioningTests(unittest.TestCase):
    def test_complete_centered_framing_is_ready(self):
        self.assertTrue(correctly_framed(framed()))

    def test_missing_face_body_or_either_hand_stays_white(self):
        for missing in ('face','body','hand'):
            result=framed()
            if missing=='face': result[2].face_landmarks=[]
            elif missing=='body': result[1].pose_landmarks=[]
            else:
                result[0].hand_landmarks.pop(); result[0].handedness.pop()
            self.assertFalse(correctly_framed(result))

    def test_clipping_low_visibility_and_insufficient_signing_space_stay_white(self):
        for problem in ('face_clipped','hand_clipped','joint_hidden','too_close','off_center','nonfinite'):
            result=framed()
            if problem=='face_clipped': result[2].face_landmarks[0][0].y=.01
            elif problem=='hand_clipped': result[0].hand_landmarks[0][8].x=.95
            elif problem=='joint_hidden': result[1].pose_landmarks[0][13].visibility=.2
            elif problem=='too_close':
                result[1].pose_landmarks[0][11].x=.2
                result[1].pose_landmarks[0][12].x=.8
            elif problem=='off_center':
                result[1].pose_landmarks[0][11].x=.55
                result[1].pose_landmarks[0][12].x=.8
            else: result[0].hand_landmarks[0][8].x=float('nan')
            self.assertFalse(correctly_framed(result),problem)

    def test_overlay_changes_color_without_resizing_or_filling_feed(self):
        for ready in (False,True):
            frame=np.zeros((540,960,3),np.uint8)
            draw_positioning_guide(frame,ready)
            self.assertEqual(frame.shape,(540,960,3))
            self.assertTrue(np.any(frame))
            self.assertTrue(np.all(frame[270,480]==0))
            if ready: self.assertGreater(frame[:,:,1].max(),frame[:,:,2].max())
            else: np.testing.assert_array_equal(frame[:,:,0],frame[:,:,1])


if __name__=='__main__': unittest.main()
