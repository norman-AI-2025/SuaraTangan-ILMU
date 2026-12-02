"""Timing/state tests for automatic capture; no model predictions are mocked."""
import unittest
import numpy as np
from auto_capture import AutoCapture


class AutoCaptureTests(unittest.TestCase):
    def test_idle_start_settle_and_no_repeats(self):
        capture=AutoCapture()
        hand={'left':np.zeros((21,2))}
        self.assertIsNone(capture.update({},0))
        self.assertEqual(capture.update(hand,.1),'start')
        self.assertIsNone(capture.update(hand,.8))
        self.assertEqual(capture.update(hand,1.4),'stop')
        for t in (2,3,5,10): self.assertIsNone(capture.update(hand,t))

    def test_hands_leave_and_reenter(self):
        capture=AutoCapture()
        hand={'right':np.zeros((21,2))}
        self.assertEqual(capture.update(hand,0),'start')
        self.assertIsNone(capture.update({},.1))
        self.assertEqual(capture.update({},.6),'stop')
        capture.finish(.6)
        self.assertIsNone(capture.update({},1.1))
        self.assertEqual(capture.update(hand,1.2),'start')

    def test_continued_motion_does_not_stop(self):
        capture=AutoCapture()
        self.assertEqual(capture.update({'left':np.zeros((21,2))},0),'start')
        for i in range(1,20):
            self.assertIsNone(capture.update({'left':np.full((21,2),i*.02)},i*.1))

    def test_rearm_on_sustained_motion_after_cooldown(self):
        capture=AutoCapture()
        hand={'left':np.zeros((21,2))}
        capture.update(hand,0)
        self.assertEqual(capture.update(hand,1.3),'stop')
        for i,t in enumerate((2.4,2.5,2.6)):
            self.assertIsNone(capture.update({'left':np.full((21,2),i*.1)},t))
        self.assertEqual(capture.update({'left':np.full((21,2),.3)},2.9),'start')

    def test_reset(self):
        capture=AutoCapture()
        hand={'left':np.zeros((21,2))}
        capture.update(hand,0); capture.finish(1); capture.reset()
        self.assertEqual(capture.update(hand,2),'start')


if __name__=='__main__': unittest.main()
