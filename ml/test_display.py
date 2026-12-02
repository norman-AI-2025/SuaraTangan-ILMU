"""Vocabulary index and sentence wrapping checks, without fake predictions."""
import unittest
import numpy as np
from glosses import GLOSSES, gloss, display_label
from preview import render, NextWordButton, SentenceToolbar
import cv2
from types import SimpleNamespace


class DisplayTests(unittest.TestCase):
    def test_sentence_winner_and_member_evidence_are_visible(self):
        from webcam_test import prediction_feedback
        # UI fixture only; this does not test or simulate recognition accuracy.
        result={'top_three':[{'label':'40'}], 'low_confidence':True,
                'members':[{'architecture':'TCN','top_three':[{'en':'Vomit','confidence':.2}]}],
                'quality':{'groups':{'left':{'detection_percent':25.}}}}
        text=' '.join(row[0] for row in prediction_feedback(result))
        self.assertIn('sentence class',text)
        self.assertIn('TCN: Vomit 20.0%',text)
        self.assertIn('left 25%',text)
        self.assertIn('Uncertain',text)

    def test_replay_preserves_capture_intervals_and_loops(self):
        from webcam_test import replay_index
        times=[10.,10.1,10.5]
        self.assertEqual(replay_index(times,0),0)
        self.assertEqual(replay_index(times,.2),1)
        self.assertEqual(replay_index(times,.6),2)
        self.assertEqual(replay_index(times,.8),0)
        self.assertEqual(replay_index([10.],3),0)

    def test_capture_feedback_prioritizes_hands_and_body(self):
        from webcam_test import CaptureFeedback
        feedback=CaptureFeedback()
        missing=(SimpleNamespace(hand_landmarks=[]),SimpleNamespace(pose_landmarks=[]),SimpleNamespace(face_landmarks=[]))
        self.assertIn('Keep signing hands visible',feedback.update(missing))
        hand=SimpleNamespace(hand_landmarks=[[SimpleNamespace(x=.5,y=.5)]])
        self.assertIn('Include shoulders and torso',feedback.update((hand,missing[1],missing[2])))
        # Missing facial landmarks alone must not request a facial close-up.
        body=SimpleNamespace(pose_landmarks=[[SimpleNamespace(x=.5,y=.5)]])
        for _ in range(60): text=feedback.update((hand,body,missing[2]))
        self.assertIn('Hands and body detected',text)
        self.assertIn('face not seen',text)

    def test_next_word_available_before_any_prediction(self):
        toolbar=SentenceToolbar()
        toolbar.draw(np.zeros((720,1280,3),np.uint8),has_result=False,accepted=False,
                     has_words=False,can_confirm=False,busy=False,allow_record=True,can_next=True)
        self.assertIn('next',[action for action,_ in toolbar.buttons])
        self.assertIn('record',[action for action,_ in toolbar.buttons])
        toolbar.on_mouse(cv2.EVENT_LBUTTONUP,400,40,0,None)
        self.assertEqual(toolbar.action,'next')

    def test_sequence_record_button_works_while_other_controls_are_locked(self):
        toolbar=SentenceToolbar()
        frame=np.zeros((720,1280,3),np.uint8)
        toolbar.draw(frame,has_result=False,accepted=False,has_words=False,can_confirm=False,busy=True,allow_record=True,sequence_live=True)
        self.assertEqual([action for action,_ in toolbar.buttons],['record'])
        toolbar.on_mouse(cv2.EVENT_LBUTTONUP,100,100,0,None)
        self.assertEqual(toolbar.action,'record')
        toolbar.draw(frame,has_result=False,accepted=False,has_words=False,can_confirm=False,busy=True,allow_record=True)
        self.assertFalse(toolbar.buttons)

    def test_sentence_toolbar_buttons_and_busy_state(self):
        toolbar=SentenceToolbar()
        frame=np.zeros((720,1280,3),np.uint8)
        toolbar.draw(frame,has_result=True,accepted=False,has_words=False,can_confirm=False,busy=False)
        self.assertEqual([action for action,_ in toolbar.buttons],['add','next'])
        toolbar.on_mouse(cv2.EVENT_LBUTTONUP,700,40,0,None)
        self.assertIsNone(toolbar.action)
        toolbar.on_mouse(cv2.EVENT_LBUTTONUP,400,40,0,None)
        self.assertEqual(toolbar.action,'next')
        toolbar.draw(frame,has_result=False,accepted=False,has_words=True,can_confirm=True,busy=False)
        self.assertEqual([action for action,_ in toolbar.buttons],['next','generate','confirm'])
        toolbar.draw(frame,has_result=True,accepted=False,has_words=True,can_confirm=True,busy=True)
        self.assertEqual(toolbar.buttons,[])

    def test_next_button_click_bounds_and_hidden_state(self):
        button=NextWordButton()
        frame=np.zeros((720,1280,3),np.uint8)
        visible=button.draw(frame,True)
        self.assertEqual(visible.shape,(806,1280,3))
        button.on_mouse(cv2.EVENT_LBUTTONUP,10,10,0,None)
        self.assertFalse(button.clicked)
        button.on_mouse(cv2.EVENT_LBUTTONUP,1100,40,0,None)
        self.assertTrue(button.clicked)
        self.assertIs(button.draw(frame,False),frame)
        self.assertIsNone(button.bounds)
        self.assertFalse(button.clicked)
        button.on_mouse(cv2.EVENT_LBUTTONUP,1100,40,0,None)
        self.assertFalse(button.clicked)

    def test_numeric_label_order(self):
        self.assertEqual(len(GLOSSES),50)
        self.assertEqual(gloss('00'),{'ms':'Badan','en':'Body'})
        self.assertEqual(gloss('02'),{'ms':'Jururawat','en':'Nurse'})
        self.assertEqual(gloss('39'),{'ms':'Perut','en':'Stomach'})
        self.assertEqual(gloss('40')['ms'],'Doktor mahu saya pergi buat x-ray')
        self.assertEqual(gloss('49')['ms'],'Saya mempunyai darah tinggi')

    def test_display_vocabulary(self):
        # Labels only: no confidence or predicted model outputs are synthesized.
        for i in range(50):
            self.assertIn(' / ',display_label({'label':f'{i:02d}'}))
        self.assertEqual(gloss('999')['en'],'Unmapped label')

    def test_hud_wraps_long_text_and_leaves_image_unmodified(self):
        frame=np.zeros((360,640,3),np.uint8)
        original=frame.copy()
        canvas=render(frame,' '.join(GLOSSES[47]),'Ready','Q exit',None,0)
        self.assertEqual(canvas.shape[1],1280)
        self.assertGreater(canvas.shape[0],720)
        np.testing.assert_array_equal(frame,original)


if __name__=='__main__': unittest.main()
