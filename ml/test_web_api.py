"""Browser transport and session lifecycle checks; no recognition accuracy claims."""
import json
import threading
import time
import unittest
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, patch
import cv2
import numpy as np
from hand_motion import MotionObservation

from web_api import Bridge, Handler, LocalServer


class BrowserApiTests(unittest.TestCase):
    def setUp(self):
        self.bridge=Bridge.__new__(Bridge)
        self.bridge.sessions={}; self.bridge.lock=threading.Lock()
        self.bridge.engine=Mock(); self.bridge.extractor=Mock()
        self.server=LocalServer(('127.0.0.1',0),Handler)
        self.server.bridge=self.bridge
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
        self.base=f'http://127.0.0.1:{self.server.server_port}/api/bim/'

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()
        for session in self.bridge.sessions.values(): session.close()

    def test_live_frames_use_session_tracking_and_release_it_on_stop(self):
        token=self.request('sessions',{'mode':'sequence','deferred':True})['id']
        detected=(SimpleNamespace(hand_landmarks=[],handedness=[]),
                  SimpleNamespace(pose_landmarks=[]),SimpleNamespace(face_landmarks=[]))
        _,encoded=cv2.imencode('.jpg',np.zeros((36,64,3),np.uint8))
        with patch('web_api.PreviewTracker') as factory:
            tracker=factory.return_value
            tracker.detect.return_value=detected
            for timestamp in (.1,.2):
                with urlopen(Request(self.base+f'sessions/{token}/frame?time={timestamp}',
                                     data=encoded.tobytes(),method='POST'),timeout=2) as received:
                    self.assertEqual(json.load(received)['overlay'],[])
            factory.assert_called_once()
            self.assertEqual(tracker.detect.call_count,2)
            self.bridge.extractor.detect.assert_not_called()
            self.request(f'sessions/{token}/stop')
            tracker.close.assert_called_once()
            self.request(f'sessions/{token}',method='DELETE')
            tracker.close.assert_called_once()

    def test_tracking_resources_close_on_session_expiry_and_delete(self):
        for expire in (False,True):
            token=self.request('sessions',{'mode':'sequence'})['id']
            session=self.bridge.sessions[token]
            tracker=Mock(); session.tracker=tracker
            if expire:
                session.touched=time.monotonic()-601
                self.bridge.expire()
            else: self.request(f'sessions/{token}',method='DELETE')
            tracker.close.assert_called_once()

    def test_positioning_preview_never_records_or_runs_inference(self):
        from test_positioning import framed
        token=self.request('sessions',{'mode':'sequence'})['id']
        _,encoded=cv2.imencode('.jpg',np.zeros((36,64,3),np.uint8))
        with patch('web_api.PreviewTracker') as factory:
            detected=framed()
            factory.return_value.detect.return_value=detected
            for expected in (True,False):
                if not expected: detected[2].face_landmarks=[]
                with urlopen(Request(self.base+f'sessions/{token}/preview',data=encoded.tobytes(),method='POST'),timeout=2) as received:
                    self.assertEqual(json.load(received)['positioned'],expected)
        self.assertEqual(len(self.bridge.sessions[token].recorder.recording),0)
        self.bridge.engine.predict.assert_not_called()
        self.request(f'sessions/{token}',method='DELETE')

    def test_sequence_idle_timer_runs_for_still_hands_or_absent_hands(self):
        from test_hand_motion import detections
        frame=np.zeros((36,64,3),np.uint8)
        _,encoded=cv2.imencode('.jpg',frame)
        for condition in ('still','still_without_pose','resting','absent'):
            with self.subTest(condition=condition):
                token=self.request('sessions',{'mode':'sequence','deferred':True})['id']
                session=self.bridge.sessions[token]
                session.video_origin=time.monotonic()+1
                with patch('web_api.PreviewTracker') as factory:
                    for index in range(1,41):
                        # Establish a moving sign, then hold it or lower hands.
                        result=detections(hands=condition!='absent' or index<11,
                                          pose=condition!='still_without_pose')
                        for points in result[0].hand_landmarks:
                            for point in points: point.x+=.02*min(index,10)
                        if condition=='resting':
                            for i in (11,12): result[1].pose_landmarks[0][i].y=.3
                            for i in (23,24): result[1].pose_landmarks[0][i].y=.85
                            if index>=11:
                                for point in result[0].hand_landmarks[0]:
                                    point.y=.8
                                    point.x+=.008*(index-10)
                        factory.return_value.detect.return_value=result
                        with urlopen(Request(self.base+f'sessions/{token}/frame?time={index/10}',
                                             data=encoded.tobytes(),method='POST'),timeout=2) as received:
                            response=json.load(received)
                        if index==20:
                            self.assertGreater(response['inactivity'],0)
                        if response['done']: break
                self.assertTrue(response['done'])
                self.assertGreaterEqual(response['inactivity']+1e-8,2)
                self.assertEqual(response['clips'],1)
                self.assertTrue(response['needs_samples'])
                self.bridge.engine.predict.assert_not_called()
                self.request(f'sessions/{token}',method='DELETE')

    def request(self,path,body=None,method='POST',origin=None):
        headers={'Content-Type':'application/json'}
        if origin: headers['Origin']=origin
        data=json.dumps(body).encode() if body is not None else None
        with urlopen(Request(self.base+path,data=data,method=method,headers=headers),timeout=2) as response:
            return json.load(response)

    def test_health_remains_available_while_inference_holds_lock(self):
        with self.bridge.lock:
            health=self.request('health',method='GET')
        self.assertTrue(health['ready'])
        self.assertEqual(health['service'],'suara-tangan-bim')

    def test_session_stop_delete_and_no_inference_on_empty_capture(self):
        token=self.request('sessions',{'mode':'word'})['id']
        recorder=self.bridge.sessions[token].recorder
        self.assertEqual((recorder.word_pause,recorder.finish_pause),(1,2))
        outcome=self.request(f'sessions/{token}/stop')
        self.assertTrue(outcome['done']); self.assertEqual(outcome['outcomes'],[])
        self.bridge.engine.predict.assert_not_called()
        self.request(f'sessions/{token}',method='DELETE')
        self.assertNotIn(token,self.bridge.sessions)
        with self.assertRaises(HTTPError) as error: self.request(f'sessions/{token}/stop')
        self.assertEqual(error.exception.code,404)

    def test_compose_accepted_words_and_reject_sentence_ids(self):
        candidate=self.request('compose',{'words':[23,28]})
        self.assertEqual(candidate['en'],'I have a cough and a fever.')
        self.assertNotEqual(self.request('compose',{'words':[40]})['status'],'candidate')
        ambiguous=self.request('compose',{'words':[1,39,20,24]})
        self.assertEqual(ambiguous['status'],'clarification')
        assigned=self.request('compose',{'words':[1,39,20,24],'groups':[
            {'body_ids':[1],'description_ids':[20]},
            {'body_ids':[39],'description_ids':[24]}]})
        self.assertEqual(assigned['en'],'I have pain in my shoulder and swelling in my stomach.')

    def test_deferred_word_waits_for_native_video_samples(self):
        token=self.request('sessions',{'mode':'word','deferred':True})['id']
        session=self.bridge.sessions[token]
        base=time.monotonic()+1
        session.video_origin=base
        frame=np.zeros((16,16,3),np.uint8)
        for index in range(35):
            session.recorder.update(frame,MotionObservation(True,moving=index<20,dt=.1,hands=('left',)),base+index*.1)
        response=self.request(f'sessions/{token}/stop')
        self.assertTrue(response['done']); self.assertTrue(response['needs_samples'])
        self.assertIsNone(response['outcomes'])
        self.assertEqual(len(response['capture_range']),2)
        self.bridge.engine.predict.assert_not_called()
        with self.assertRaises(HTTPError): self.request(f'sessions/{token}/recognize')
        _,encoded=cv2.imencode('.png',frame)
        for _ in range(64):
            with urlopen(Request(self.base+f'sessions/{token}/sample',data=encoded.tobytes(),method='POST',headers={'Content-Type':'image/png'}),timeout=2) as received:
                self.assertIn('samples',json.load(received))
        # Transport fixture only: verify the recorded samples reach inference once.
        prediction={'top_three':[{'label':'23'}],'low_confidence':False}
        with patch('web_api.predict_clip',return_value=prediction) as predict:
            result=self.request(f'sessions/{token}/recognize')
            self.assertFalse(result['needs_samples'])
            self.assertEqual(result['outcomes'][0]['result'],prediction)
            self.request(f'sessions/{token}/recognize')
            predict.assert_called_once()
        self.assertEqual(len(session.samples),0)

    def test_sequence_recognizes_each_recorded_word_before_composing(self):
        token=self.request('sessions',{'mode':'sequence','deferred':True})['id']
        session=self.bridge.sessions[token]
        base=time.monotonic()+1
        session.video_origin=base
        frame=np.zeros((16,16,3),np.uint8)
        for index in range(75):
            elapsed=index*.1
            moving=elapsed<1.8 or 3.1<=elapsed<4.9
            if session.recorder.update(frame,MotionObservation(True,moving=moving,dt=.1,hands=('left',)),base+elapsed): break
        response=self.request(f'sessions/{token}/stop')
        self.assertEqual(response['clips'],2)
        self.assertEqual(len(response['capture_ranges']),2)
        self.assertGreaterEqual(session.recorder.inactivity,2-1e-8)
        with self.assertRaises(HTTPError) as error:
            self.request(f'sessions/{token}/compose')
        self.assertEqual(error.exception.code,400)
        _,encoded=cv2.imencode('.png',frame)
        predictions=[{'top_three':[{'label':label}],'low_confidence':False} for label in ('23','28')]
        with patch('web_api.predict_clip',side_effect=predictions) as predict:
            for clip in range(2):
                for _ in range(64):
                    with urlopen(Request(self.base+f'sessions/{token}/sample?clip={clip}',data=encoded.tobytes(),method='POST'),timeout=2) as received: received.read()
                result=self.request(f'sessions/{token}/recognize?clip={clip}')
                if clip==0:
                    self.assertIsNone(result['sentence'])
                    self.assertTrue(result['needs_samples'])
                    with self.assertRaises(HTTPError): self.request(f'sessions/{token}/compose')
            self.assertEqual(predict.call_count,2)
        self.assertEqual(result['sentence']['en'],'I have a cough and a fever.')
        self.assertFalse(result['needs_samples'])
        self.assertEqual(self.request(f'sessions/{token}/compose')['en'],'I have a cough and a fever.')

    def test_final_sentence_preserves_multiple_nouns_and_descriptions(self):
        token=self.request('sessions',{'mode':'sequence','deferred':True})['id']
        session=self.bridge.sessions[token]
        words=[1,20,24,39,25]
        session.completed=True
        session.recorder.clips=[None]*len(words)
        session.outcomes=[{'clip':index+1,'result':{'top_three':[{'label':str(label)}],
                          'low_confidence':False}} for index,label in enumerate(words)]
        sentence=self.request(f'sessions/{token}/compose')
        self.assertEqual(sentence['status'],'candidate')
        self.assertEqual(sentence['words'],words)
        self.assertEqual(sentence['en'],'I have pain and swelling in my shoulder and itching on my stomach.')
        # Failed recognition must not turn the remaining words into a partial sentence.
        session.outcomes[1]={'clip':2,'error':'Hands were not visible'}
        self.assertEqual(self.request(f'sessions/{token}/compose')['status'],'clarification')

    def test_unknown_mode_cross_origin_and_invalid_frame(self):
        with self.assertRaises(HTTPError): self.request('sessions',{'mode':'unknown'})
        with self.assertRaises(HTTPError) as error:
            self.request('sessions',{'mode':'word'},origin='https://example.com')
        self.assertEqual(error.exception.code,403)
        token=self.request('sessions',{'mode':'sequence'})['id']
        with self.assertRaises(HTTPError) as error: self.request(f'sessions/{token}/frame',{'invalid':'frame'})
        self.assertEqual(error.exception.code,400)
        self.bridge.extractor.detect.assert_not_called()

    def test_idle_sessions_expire_and_limit_is_enforced(self):
        tokens=[self.request('sessions',{'mode':'word'})['id'] for _ in range(4)]
        with self.assertRaises(HTTPError) as error: self.request('sessions',{'mode':'word'})
        self.assertEqual(error.exception.code,429)
        self.bridge.sessions[tokens[0]].touched=time.monotonic()-601
        self.bridge.expire()
        self.assertNotIn(tokens[0],self.bridge.sessions)
        self.assertIn('id',self.request('sessions',{'mode':'word'}))


if __name__=='__main__': unittest.main()
