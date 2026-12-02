"""Preview ordering and lifecycle tests; not recognition accuracy tests."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from unittest.mock import Mock, patch
import unittest
import numpy as np
from preview_tracking import PreviewTracker


class PreviewTrackingTests(unittest.TestCase):
    def test_browser_face_refresh_is_bounded_while_hands_and_pose_run_every_frame(self):
        tracker=PreviewTracker.__new__(PreviewTracker)
        tracker.stack=ExitStack(); tracker.last_timestamp=-1
        tracker.face_interval_ms=100; tracker.last_face_timestamp=None; tracker.face_result=None
        tracker.workers=tracker.stack.enter_context(ThreadPoolExecutor(max_workers=3))
        tracker.detectors=[Mock() for _ in range(3)]
        face1=object(); face2=object()
        tracker.detectors[2].detect_for_video.side_effect=[face1,face2]
        try:
            with patch('preview_tracking.time.monotonic_ns',side_effect=[100_000_000,130_000_000,160_000_000,200_000_000]):
                results=[tracker.detect(np.zeros((16,16,3),np.uint8)) for _ in range(4)]
            self.assertEqual([d.detect_for_video.call_count for d in tracker.detectors],[4,4,2])
            self.assertIs(results[0][2],face1); self.assertIs(results[2][2],face1)
            self.assertIs(results[3][2],face2)
        finally: tracker.close()

    def test_invalid_face_intervals_are_rejected(self):
        for value in (-1,float('nan'),float('inf')):
            with self.assertRaises(ValueError): PreviewTracker(face_interval_seconds=value)

    def test_preview_reacquisition_settings_are_separate_from_image_extraction(self):
        from preview_tracking import vision
        from extractor import Extractor
        with patch.object(vision.HandLandmarker,'create_from_options') as hand, \
             patch.object(vision.PoseLandmarker,'create_from_options') as pose, \
             patch.object(vision.FaceLandmarker,'create_from_options'):
            tracker=PreviewTracker()
            try:
                hand_options=hand.call_args.args[0]
                pose_options=pose.call_args.args[0]
                self.assertEqual(hand_options.running_mode,vision.RunningMode.VIDEO)
                self.assertEqual(hand_options.num_hands,2)
                self.assertEqual(hand_options.min_hand_detection_confidence,.5)
                self.assertEqual(hand_options.min_hand_presence_confidence,.6)
                self.assertEqual(hand_options.min_tracking_confidence,.6)
                self.assertEqual(pose_options.min_pose_presence_confidence,.6)
                self.assertEqual(pose_options.min_tracking_confidence,.6)
            finally: tracker.close()
            extractor=Extractor()
            try:
                options=hand.call_args.args[0]
                self.assertEqual(options.running_mode,vision.RunningMode.IMAGE)
                self.assertEqual(options.min_hand_presence_confidence,.5)
                self.assertEqual(options.min_tracking_confidence,.5)
            finally: extractor.close()

    def test_frames_share_monotonic_timestamps_across_independent_tasks(self):
        tracker=PreviewTracker.__new__(PreviewTracker)
        tracker.stack=ExitStack()
        tracker.last_timestamp=-1
        tracker.face_interval_ms=0; tracker.last_face_timestamp=None; tracker.face_result=None
        tracker.workers=tracker.stack.enter_context(ThreadPoolExecutor(max_workers=3))
        tracker.detectors=[Mock() for _ in range(3)]
        for index,detector in enumerate(tracker.detectors): detector.detect_for_video.return_value=index
        try:
            # Several frames within the same millisecond must still increase.
            with patch('preview_tracking.time.monotonic_ns',return_value=100_000_000):
                for _ in range(3):
                    self.assertEqual(tracker.detect(np.zeros((16,16,3),np.uint8)),(0,1,2))
            for detector in tracker.detectors:
                self.assertEqual([call.args[1] for call in detector.detect_for_video.call_args_list],[100,101,102])
        finally: tracker.close()

    def test_detector_failure_is_propagated_after_all_tasks_finish(self):
        tracker=PreviewTracker.__new__(PreviewTracker)
        tracker.stack=ExitStack(); tracker.last_timestamp=-1
        tracker.face_interval_ms=0; tracker.last_face_timestamp=None; tracker.face_result=None
        tracker.workers=tracker.stack.enter_context(ThreadPoolExecutor(max_workers=3))
        tracker.detectors=[Mock() for _ in range(3)]
        tracker.detectors[0].detect_for_video.side_effect=ValueError('fixture error')
        try:
            with self.assertRaisesRegex(ValueError,'fixture error'):
                tracker.detect(np.zeros((16,16,3),np.uint8))
            for detector in tracker.detectors: detector.detect_for_video.assert_called_once()
        finally: tracker.close()


if __name__=='__main__': unittest.main()
