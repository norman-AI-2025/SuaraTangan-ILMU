"""Quality/score accounting and correction tests using REAL exported model outputs.

The zero diagnostic tensor is NOT a BIM sample or a recognition accuracy claim.
No model prediction, confidence score or inference call is mocked.
"""
import copy
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace as NS
import unittest
import numpy as np
from diagnostics import DiagnosticSession, canonical_label, capture_timing, detection_quality
from diagnostic_ui import LabelEntry
from sequence_review import SequenceReview


class QualityTests(unittest.TestCase):
    def test_missing_percentage_weights_landmark_groups(self):
        quality=detection_quality((NS(hand_landmarks=[],handedness=[]),NS(pose_landmarks=[]),NS(face_landmarks=[])))
        self.assertEqual(quality['missing_landmark_percent'],100)
        self.assertTrue(quality['pose_normalization_fallback'])
        points=[NS(x=.5,y=.5,z=0.) for _ in range(21)]
        quality=detection_quality((NS(hand_landmarks=[points],handedness=[[NS(category_name='Left',score=.9)]]),
                                   NS(pose_landmarks=[]),NS(face_landmarks=[])))
        self.assertAlmostEqual(quality['missing_landmark_percent'],100*59/80)
        self.assertEqual(quality['handedness_scores']['left'],.9)

    def test_timestamp_statistics_use_actual_time(self):
        report=capture_timing([10.,10.1,10.3,10.6])
        self.assertAlmostEqual(report['duration_seconds'],.6)
        self.assertAlmostEqual(report['effective_fps'],5)
        self.assertAlmostEqual(report['frame_interval_ms']['max'],300)
        self.assertEqual(report['frame_count'],4)

    def test_label_entry_supports_any_word_and_rejects_sentence_correction(self):
        entry=LabelEntry(); entry.start('correction')
        entry.feed(ord('3')); entry.feed(ord('9'))
        self.assertEqual(entry.feed(13),('correction','39'))
        entry.start('correction'); entry.feed(ord('4')); entry.feed(ord('0'))
        self.assertIsNone(entry.feed(13)); self.assertTrue(entry.active)
        entry.feed(27); self.assertFalse(entry.active)
        for label in ('-1','50','frog','1.0'):
            with self.assertRaises(ValueError): canonical_label(label)

    def test_failure_and_unlabelled_accounting_and_report_roundtrip(self):
        session=DiagnosticSession()
        session.record(source='live',expected='23',error='No detectable hand landmarks')
        session.record(source='live',expected=None,error='No detectable hand landmarks')
        stats=session.summary()['by_source']['live']
        self.assertEqual(stats['attempts'],2); self.assertEqual(stats['labelled_attempts'],1)
        self.assertEqual(stats['accuracy'],0); self.assertEqual(stats['extraction_failures'],2)
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'report.json'; session.save(path)
            restored=DiagnosticSession(path)
            self.assertEqual(restored.summary(),session.summary())


class RealModelDiagnosticsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from engine import Ensemble
        cls.engine=Ensemble(words_only=True)
        cls.result=cls.engine.predict(np.zeros((64,243),np.float32))

    def test_real_members_and_mean_are_unmodified_probabilities(self):
        result=self.result
        self.assertEqual([m['architecture'] for m in result['members']],['Transformer','TCN'])
        mean=np.mean([m['probabilities'] for m in result['members']],axis=0)
        np.testing.assert_allclose(mean,result['probabilities'],atol=1e-7)
        for member in [result,*result['members']]:
            probabilities=np.asarray(member['probabilities'])
            self.assertAlmostEqual(float(probabilities.sum()),1.,places=5)
            top=member.get('all_top_three',member['top_three'])
            self.assertEqual([p['class_id'] for p in top],np.argsort(probabilities)[::-1][:3].tolist())
            for p in top: self.assertAlmostEqual(p['confidence'],probabilities[p['class_id']],places=7)
        self.assertEqual(result['all_low_confidence'],max(result['probabilities'])<self.engine.config['threshold'])

    def test_accuracy_corrections_never_rewrite_predictions(self):
        result=copy.deepcopy(self.result); original=copy.deepcopy(result)
        actual=result['all_top_three'][0]['label']
        expected=f'{(int(actual)+1)%40:02d}'
        session=DiagnosticSession()
        trial=session.record(source='live',expected=expected,result=result)
        trial['corrected_word']=expected
        self.assertEqual(session.summary()['by_source']['live']['accuracy'],0)
        self.assertEqual(result,original)
        session.record(source='kaggle',expected=expected,result=result)
        self.assertIn(expected,session.summary()['live_vs_kaggle'])
        # Actual model outputs, with expected equal to observed top-1, test only
        # the accounting formula; this is not evidence of recognition accuracy.
        session.record(source='live',expected=actual,result=result)
        self.assertEqual(session.summary()['by_source']['live']['accuracy'],.5)

    def test_real_low_confidence_needs_review_before_confirmation(self):
        self.assertTrue(self.result['all_low_confidence'],'If exports change, select a new actual low-confidence diagnostic input')
        review=SequenceReview([{'clip':1,'result':copy.deepcopy(self.result)}])
        self.assertTrue(review.entries[0].needs_review)
        # Correcting a proposal changes only user intent, never model probability.
        original=copy.deepcopy(review.outcomes)
        review.correct('23'); review.generate(); review.confirm()
        self.assertEqual(review.candidate.en,'I have a cough.')
        self.assertEqual(review.outcomes,original)
        review.correct('28'); self.assertFalse(review.confirmed)
        self.assertIsNone(review.candidate)

    def test_sequence_correction_delete_reorder_regenerate_and_confirm(self):
        outcomes=[{'clip':i+1,'result':copy.deepcopy(self.result)} for i in range(4)]
        original=copy.deepcopy(outcomes)
        review=SequenceReview(outcomes)
        for i,label in enumerate(('23','28','32','38')):
            review.selected=i; review.correct(label)
        candidate=review.generate()
        self.assertEqual(candidate.en,'I have a cough, a fever, a sore throat and feel tired.')
        self.assertEqual(candidate.ms,'Saya mengalami batuk, demam, sakit tekak dan berasa penat.')
        review.confirm(); self.assertTrue(review.confirmed)
        review.move(-1); self.assertFalse(review.confirmed)
        review.remove(); self.assertEqual(len(review.entries),3)
        review.generate(); self.assertFalse(review.confirmed)
        self.assertEqual(outcomes,original)
        self.assertEqual(len({e.clip for e in review.entries}),3)

    def test_unreadable_word_is_not_silently_omitted(self):
        review=SequenceReview([{'clip':1,'result':copy.deepcopy(self.result)},{'clip':2,'error':'No hands'}])
        self.assertEqual(len(review.entries),2)
        self.assertEqual(review.generate().status,'clarification')
        with self.assertRaises(ValueError): review.confirm()
        review.selected=1; review.correct('28')
        review.selected=0; review.correct('23')
        review.generate(); review.confirm()
        self.assertEqual(review.candidate.en,'I have a cough and a fever.')

    def test_incomplete_recording_requires_rerecording(self):
        review=SequenceReview([{'clip':1,'result':copy.deepcopy(self.result)}],incomplete=True)
        review.correct('23')
        self.assertEqual(review.generate().status,'clarification')
        with self.assertRaises(ValueError): review.confirm()

    def test_each_clip_is_processed_exactly_once_and_no_hands_rejected(self):
        from extractor import Extractor
        from webcam_test import predict_sequence
        extractor=Extractor()
        try:
            # Blank images exercise the real detectors and rejected-clip path.
            # Counting progress records observes calls without mocking inference.
            progress=[]
            outcomes=predict_sequence(self.engine,extractor,[[np.zeros((64,64,3),np.uint8)] for _ in range(2)],progress=progress.append)
        finally: extractor.close()
        self.assertEqual([item['clip'] for item in outcomes],[1,2])
        self.assertTrue(all('error' in item for item in outcomes))
        self.assertEqual([(p['clip'],p['stage']) for p in progress if p['stage'].startswith('Extracting')],
                         [(1,'Extracting full-resolution landmarks'),(2,'Extracting full-resolution landmarks')])
        self.assertEqual([p['completed'] for p in progress if p['stage']=='Word processed'],[1,2])
        self.assertTrue(all(item['quality']['missing_landmark_percent']==100 for item in outcomes))


if __name__=='__main__': unittest.main()
