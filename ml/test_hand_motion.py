"""Synthetic landmark geometry tests only, never synthetic recognition outputs."""
from types import SimpleNamespace as NS
import unittest
import numpy as np
from hand_motion import MotionTracker, body_relative_hands, resting_hands


def landmark(x=.4,y=.4,visibility=1.): return NS(x=x,y=y,z=0.,visibility=visibility)


def detections(*,hands=True,pose=True,offset=0.,scale=1.):
    points=[landmark((.4+offset)*scale,(.4+offset)*scale) for _ in range(21)]
    pose_points=[landmark((.5+offset)*scale,(.5+offset)*scale) for _ in range(33)]
    pose_points[11].x=(.3+offset)*scale; pose_points[12].x=(.7+offset)*scale
    return (NS(hand_landmarks=[points] if hands else [],handedness=[[NS(category_name='Left',score=.9)]] if hands else []),
            NS(pose_landmarks=[pose_points] if pose else []),NS(face_landmarks=[]))


class HandMotionTests(unittest.TestCase):
    def test_lowered_visible_hands_count_as_rest_when_hips_are_out_of_view(self):
        tracker=MotionTracker(smoothing_seconds=0)
        for t in np.arange(0,2,.1):
            detected=self.resting_detection(t)
            for i in (23,24): detected[1].pose_landmarks[0][i].visibility=0
            self.assertEqual(resting_hands(detected),('left',))
            observation=tracker.observe(detected,t)
            if t>0:
                self.assertTrue(observation.resting)
                self.assertFalse(observation.moving)

    def test_cropped_hips_do_not_classify_raised_hand_as_rest(self):
        detected=self.resting_detection(0)
        for i in (23,24): detected[1].pose_landmarks[0][i].visibility=0
        for point in detected[0].hand_landmarks[0]: point.y=.4
        self.assertEqual(resting_hands(detected),())

    def test_lowered_visible_hands_finish_recording_without_disappearing(self):
        from hand_motion import MotionObservation
        from sequence_recorder import SequenceRecorder
        recorder=SequenceRecorder(0,countdown_seconds=0,word_pause=1,finish_pause=2)
        frame=np.zeros((16,16,3),dtype=np.uint8)
        for t in np.arange(0,1,.1):
            recorder.update(frame,MotionObservation(True,True,.3,.1,('left',)),t)
        tracker=MotionTracker(smoothing_seconds=0)
        for t in np.arange(1,3.5,.1):
            detected=self.resting_detection(t)
            for i in (23,24): detected[1].pose_landmarks[0][i].visibility=0
            observation=tracker.observe(detected,t)
            self.assertFalse(observation.hands_absent)
            if recorder.update(frame,observation,t): break
        self.assertIsNotNone(recorder.reason)
        self.assertEqual(len(recorder.clips),1)
        self.assertGreaterEqual(recorder.inactivity,2-1e-8)

    def resting_detection(self, t, *, speed=.08, finger=False):
        result=detections()
        for i in (11,12): result[1].pose_landmarks[0][i].y=.3
        for i in (23,24): result[1].pose_landmarks[0][i].y=.85
        for point in result[0].hand_landmarks[0]:
            point.y=.8; point.x+=speed*t
        if finger: result[0].hand_landmarks[0][8].x+=.08*np.sin(2*np.pi*5*t)
        return result

    def test_small_whole_hand_movement_at_rest_counts_as_idle(self):
        tracker=MotionTracker(smoothing_seconds=0)
        for t in np.arange(0,2,.1):
            result=tracker.observe(self.resting_detection(t),t)
            if t>0:
                self.assertTrue(result.reliable)
                self.assertTrue(result.resting)
                self.assertFalse(result.moving)

    def test_rest_zone_does_not_hide_fast_movement_or_finger_articulation(self):
        for kwargs in ({'speed':.4},{'speed':0,'finger':True}):
            tracker=MotionTracker(smoothing_seconds=0)
            for t in np.arange(0,1,1/30):
                result=tracker.observe(self.resting_detection(t,**kwargs),t)
                if t>.3:
                    self.assertTrue(result.moving)
                    self.assertFalse(result.resting)

    def test_raised_hands_keep_normal_movement_sensitivity(self):
        tracker=MotionTracker(smoothing_seconds=0)
        for t in np.arange(0,1,.1):
            detected=self.resting_detection(t)
            for point in detected[0].hand_landmarks[0]: point.y=.4
            result=tracker.observe(detected,t)
            if t>0: self.assertTrue(result.moving)

    def test_fingers_trigger_motion_with_stationary_wrist_and_other_hand(self):
        tracker=MotionTracker(smoothing_seconds=0)
        initial={side:np.zeros((21,2)) for side in ('left','right')}
        tracker.update(initial,0)
        moved={side:p.copy() for side,p in initial.items()}
        moved['right'][8,0]=.1
        result=tracker.update(moved,.1)
        self.assertTrue(result.reliable); self.assertTrue(result.moving)
        self.assertEqual(moved['right'][0,0],0)

    def test_body_translation_and_scale_cancel(self):
        original,_=body_relative_hands(detections())
        translated,_=body_relative_hands(detections(offset=.2,scale=1.5))
        np.testing.assert_allclose(original['left'],translated['left'],atol=1e-14)

    def test_pose_missing_and_low_visibility_are_unreliable(self):
        positions,warning=body_relative_hands(detections(pose=False))
        self.assertEqual(positions,{}); self.assertTrue(warning)
        result=detections(); result[1].pose_landmarks[0][11].visibility=.1
        self.assertFalse(body_relative_hands(result)[0])

    def test_no_hands_is_unknown_not_inactivity(self):
        tracker=MotionTracker()
        self.assertFalse(tracker.observe(detections(hands=False),0).reliable)

    def test_detector_absence_distinct_from_pose_failure_and_camera_gap(self):
        tracker=MotionTracker()
        tracker.observe(detections(),0)
        observation=tracker.observe(detections(hands=False),.1)
        self.assertTrue(observation.hands_absent)
        self.assertAlmostEqual(observation.dt,.1)
        self.assertFalse(tracker.observe(detections(),.2).hands_absent)
        self.assertFalse(tracker.observe(detections(pose=False),.3).hands_absent)
        self.assertFalse(tracker.observe(detections(hands=False),3).hands_absent)

    def test_visible_hand_still_measurable_when_other_hand_disappears(self):
        tracker=MotionTracker()
        both={s:np.zeros((21,2)) for s in ('left','right')}
        tracker.update(both,0)
        tracker.update(both,.1)
        result=tracker.update({'left':both['left']},.2)
        self.assertTrue(result.reliable)
        self.assertFalse(result.moving)

    def test_small_frame_jitter_does_not_sustain_movement(self):
        tracker=MotionTracker()
        for t in np.arange(0,3,1/30):
            result=tracker.update({'left':np.full((21,2),.0025*np.sin(2*np.pi*7*t))},t)
            if t>.5: self.assertFalse(result.moving)

    def test_repetitive_finger_motion_does_not_cancel_at_window_period(self):
        tracker=MotionTracker()
        for t in np.arange(0,2,1/30):
            positions=np.zeros((21,2))
            positions[5:9,0]=.08*np.sin(2*np.pi*5*t)
            result=tracker.update({'left':positions},t)
            if t>.5: self.assertTrue(result.moving)

    def test_visible_still_hands_remain_reliable_during_extended_pose_loss(self):
        tracker=MotionTracker()
        tracker.observe(detections(),0)
        tracker.observe(detections(),.1)
        for t in np.arange(.2,3,.1):
            result=tracker.observe(detections(pose=False),t)
            self.assertTrue(result.reliable)
            self.assertFalse(result.moving)

    def test_hand_only_tracking_detects_stillness_and_finger_movement(self):
        tracker=MotionTracker(smoothing_seconds=0)
        self.assertFalse(tracker.observe(detections(pose=False),0).reliable)
        still=tracker.observe(detections(pose=False),.1)
        self.assertTrue(still.reliable)
        self.assertFalse(still.moving)
        moved=detections(pose=False)
        moved[0].hand_landmarks[0][8].x+=.1
        self.assertTrue(tracker.observe(moved,.2).moving)

    def test_acquiring_pose_after_hand_only_tracking_does_not_invent_movement(self):
        tracker=MotionTracker()
        tracker.observe(detections(pose=False),0)
        tracker.observe(detections(pose=False),.1)
        self.assertFalse(tracker.observe(detections(),.2).moving)
        result=tracker.observe(detections(),.3)
        self.assertTrue(result.reliable)
        self.assertFalse(result.moving)

    def test_noise_deadband_and_smoothing(self):
        tracker=MotionTracker()
        for i in range(30):
            result=tracker.update({'left':np.full((21,2),(-1)**i*.0001)},i*.04)
            self.assertFalse(result.moving)
        self.assertLess(result.magnitude,.12)

    def test_elapsed_time_changes_speed_not_assumed_fps(self):
        start={'left':np.zeros((21,2))}; end={'left':np.full((21,2),.02)}
        fast=MotionTracker(smoothing_seconds=0,deadband=0)
        slow=MotionTracker(smoothing_seconds=0,deadband=0)
        fast.update(start,0); slow.update(start,0)
        a=fast.update(end,.1); b=slow.update(end,.2)
        self.assertAlmostEqual(a.magnitude,2*b.magnitude)

    def test_temporary_missing_hand_reacquires_without_motion_spike(self):
        tracker=MotionTracker()
        tracker.update({'left':np.zeros((21,2))},0)
        self.assertFalse(tracker.update({},.1).reliable)
        self.assertFalse(tracker.update({'left':np.ones((21,2))},.2).reliable)
        stable=tracker.update({'left':np.ones((21,2))},.3)
        self.assertTrue(stable.reliable); self.assertFalse(stable.moving)

    def test_long_camera_gap_is_unknown(self):
        tracker=MotionTracker()
        tracker.update({'left':np.zeros((21,2))},0)
        self.assertFalse(tracker.update({'left':np.zeros((21,2))},3).reliable)

    def test_nonfinite_settings_rejected(self):
        for kwargs in ({'threshold':float('nan')},{'smoothing_seconds':float('inf')},{'deadband':-1}):
            with self.assertRaises(ValueError): MotionTracker(**kwargs)


if __name__=='__main__': unittest.main()
