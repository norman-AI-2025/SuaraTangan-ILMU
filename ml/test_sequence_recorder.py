"""Deterministic frame/motion tests; no model outputs are synthesized."""
import unittest
import numpy as np
from hand_motion import MotionObservation
from sequence_recorder import RamClip, SequenceRecorder, SingleRecorder, WordRecorder, RecordingState, recording_draft, compose_recorded_words


class SequenceRecorderTests(unittest.TestCase):
    def setUp(self):
        self.frame=np.arange(16*16*3,dtype=np.uint8).reshape(16,16,3)

    def make(self,**kwargs):
        return SequenceRecorder(0,**{'countdown_seconds':0,**kwargs})

    def tick(self,recorder,t,moving=False,reliable=True,hands=('left','right')):
        return recorder.update(self.frame,MotionObservation(reliable,moving,.3 if moving else 0.,.1,hands,
                                                            '' if reliable else 'Tracking failed'),round(t,6))

    def movement(self,r,start,duration=1.):
        for t in np.arange(start,start+duration,.1): self.tick(r,t,True)
        return round(start+duration,6)

    def pause(self,r,start,duration):
        for t in np.arange(start,start+duration+.0001,.1):
            if self.tick(r,t): return round(float(t),6)
        return None

    def test_lossless_full_resolution_frame_roundtrip_and_view(self):
        clip=RamClip(); original=self.frame.copy()
        self.assertTrue(clip.append(self.frame,100000)); self.frame[:]=0
        np.testing.assert_array_equal(clip[0],original)
        self.assertFalse(clip.append(original,1))
        self.assertEqual(len(clip),1)

    def test_countdown_records_no_frames_and_state_history(self):
        r=SequenceRecorder(0)
        self.tick(r,0); self.tick(r,2.9)
        self.assertEqual(r.state,RecordingState.COUNTDOWN); self.assertEqual(len(r.recording),0)
        self.tick(r,3)
        self.assertIn('RECORDING',r.history); self.assertEqual(len(r.recording),1)

    def test_next_word_captures_only_one_word_at_two_seconds(self):
        r=WordRecorder(0,countdown_seconds=0)
        end=self.movement(r,0)
        stopped=self.pause(r,end,2.1)
        self.assertIsNotNone(stopped)
        self.assertEqual(len(r.clips),1)
        self.assertLess(r.inactivity,5)
        self.assertIn('Single word',r.reason)

    def test_next_word_waits_for_sign_movement_and_bounds_idle_buffer(self):
        r=WordRecorder(0,countdown_seconds=0)
        for t in np.arange(0,20,.1): self.assertFalse(self.tick(r,t))
        self.assertFalse(r.armed)
        self.assertIsNone(r.started)
        self.assertEqual(r.clips,[])
        self.assertLessEqual(len(r.timestamps),6)
        end=self.movement(r,20)
        self.pause(r,end,2.1)
        self.assertTrue(r.armed)
        self.assertEqual(len(r.clips),1)
        self.assertGreaterEqual(r.boundaries[0].start_seconds,0)
        count=len(r.recording)
        self.assertTrue(self.tick(r,30,moving=True))
        self.assertEqual(len(r.recording),count)

    def test_restored_record_button_starts_and_updates_current_recorder(self):
        from webcam_test import create_sequence_recording, sequence_status
        sequence,motion=create_sequence_recording(10)
        self.assertEqual(sequence.countdown_until,10)
        positions={'left':np.zeros((21,2))}
        self.assertFalse(sequence.update(self.frame,motion.update(positions,10),10))
        self.assertEqual(len(sequence.recording),1)
        status=sequence_status(sequence,10)
        self.assertIn('RECORDING SEQUENCE',status)
        self.assertIn('TRACKING',status)
        self.assertEqual(sequence.word_pause,1)
        self.assertEqual(sequence.finish_pause,2)
        sequence.stop()
        self.assertIsNotNone(sequence.reason)

    def test_next_word_and_make_sentence_keep_explicit_word_buffer_separate(self):
        from webcam_test import create_word_capture
        from sentence_engine import WordBuffer
        buffer=WordBuffer(); buffer.add(23)
        single,_=create_word_capture(0)
        self.assertIsInstance(single,WordRecorder)
        self.assertEqual(single.word_pause,1)
        for t in np.arange(0,5,.1): self.assertFalse(self.tick(single,t))
        self.assertFalse(single.armed)
        end=self.movement(single,5,1.5)
        self.pause(single,end,2.1)
        self.assertEqual(len(single.clips),1)
        self.assertEqual(buffer.words,[23])
        self.assertIsNone(buffer.candidate)
        # User acceptance is separate from capture/model inference.
        buffer.add(28)
        self.assertIsNone(buffer.candidate)
        self.assertEqual(buffer.generate().en,'I have a cough and a fever.')

    def test_one_word_then_five_seconds_uses_same_timer(self):
        r=self.make(); end=self.movement(r,0)
        self.pause(r,end,2.1)
        self.assertEqual(len(r.clips),1)
        self.assertIsNone(r.reason)
        self.assertGreaterEqual(r.inactivity,2)
        stop=self.pause(r,3.2,3.)
        self.assertIsNotNone(stop); self.assertLessEqual(stop,6.1)
        self.assertEqual(len(r.clips),1)
        self.assertIn('5 seconds',r.reason)
        self.assertIn('WORD_BOUNDARY_MARKED',r.history)
        self.assertIn('WAITING_FOR_NEXT_WORD',r.history)
        self.assertEqual(r.state,RecordingState.RECORDING_COMPLETED)

    def test_two_words_separated_by_two_seconds(self):
        r=self.make(); end=self.movement(r,0); self.pause(r,end,2.1)
        end=self.movement(r,3.2); self.pause(r,end,5.1)
        self.assertEqual(len(r.clips),2); self.assertIsNotNone(r.reason)
        self.assertLessEqual(r.boundaries[0].stop_index,r.boundaries[1].start_index)
        self.assertLess(r.boundaries[0].end_seconds,r.boundaries[1].start_seconds)

    def test_four_words_preserve_order_and_no_duplicates(self):
        r=self.make()
        for start in (0,3.2,6.4,9.6):
            end=self.movement(r,start); self.pause(r,end,2.1)
        self.assertEqual(len(r.clips),4)
        self.pause(r,12.8,3.)
        before=len(r.clips); r.stop(); r.stop()
        self.assertEqual(len(r.clips),before)
        self.assertTrue(all(len(c)>0 for c in r.clips))
        self.assertEqual([b.start_seconds for b in r.boundaries],sorted(b.start_seconds for b in r.boundaries))

    def test_resuming_at_three_or_four_seconds_does_not_stop(self):
        for pause in (3.,4.):
            with self.subTest(pause=pause):
                r=self.make(); end=self.movement(r,0); self.pause(r,end,pause)
                self.assertIsNone(r.reason)
                end=self.movement(r,end+pause+.1)
                self.assertEqual(r.inactivity,0)
                self.pause(r,end,5.1)
                self.assertEqual(len(r.clips),2)

    def test_resume_before_two_seconds_keeps_single_word(self):
        r=self.make(); end=self.movement(r,0); self.pause(r,end,1.5)
        end=self.movement(r,2.6); self.pause(r,end,5.1)
        self.assertEqual(len(r.clips),1)

    def test_inactivity_thresholds_do_not_fire_early(self):
        r=self.make(); self.movement(r,0)
        self.pause(r,1.,1.9)
        self.assertEqual(len(r.clips),0)
        self.tick(r,3.)
        self.assertEqual(len(r.clips),1)
        self.assertIsNone(r.reason)
        self.pause(r,3.1,2.8)
        self.assertIsNone(r.reason)
        self.assertTrue(self.tick(r,6.))
        self.assertEqual(len(r.clips),1)

    def test_single_frame_motion_noise_does_not_reset_pause(self):
        r=self.make(); self.movement(r,0); self.pause(r,1.,1.)
        before=r.inactivity
        self.tick(r,2.1,moving=True)
        self.assertEqual(r.inactivity,before)
        self.tick(r,2.2)
        self.assertGreaterEqual(r.inactivity,before)
        self.assertEqual(len(r.clips),0)

    def test_tracking_loss_after_boundary_cannot_complete_recording(self):
        r=self.make(); self.movement(r,0); self.pause(r,1.,2.1)
        self.assertEqual(len(r.clips),1)
        for t in np.arange(3.2,8,.1): self.tick(r,t,reliable=False,hands=())
        self.assertIsNone(r.reason)
        self.assertTrue(r.warning)

    def test_no_hands_prolonged_inactivity_never_auto_finishes(self):
        r=self.make()
        for t in np.arange(0,20,.1): self.tick(r,t,reliable=False,hands=())
        self.assertIsNone(r.reason); self.assertEqual(r.clips,[])
        self.assertTrue(r.warning)

    def absent_tick(self,r,t):
        return r.update(self.frame,MotionObservation(False,dt=.1,hands_absent=True),round(t,6))

    def test_confirmed_no_hands_marks_word_at_two_and_finishes_at_five(self):
        r=self.make(); self.movement(r,0)
        for t in np.arange(1,3,.1): self.assertFalse(self.absent_tick(r,t))
        self.assertEqual(len(r.clips),0)
        self.assertFalse(self.absent_tick(r,3))
        self.assertEqual(len(r.clips),1)
        for t in np.arange(3.1,6,.1): self.assertFalse(self.absent_tick(r,t))
        self.assertTrue(self.absent_tick(r,6))
        self.assertEqual(len(r.clips),1)

    def test_no_hands_before_a_sign_never_finishes_recording(self):
        r=self.make()
        for t in np.arange(0,10,.1): self.assertFalse(self.absent_tick(r,t))
        self.assertEqual(r.clips,[])
        self.assertEqual(r.inactivity,0)

    def test_still_hands_then_absence_continue_same_pause(self):
        r=self.make(); self.movement(r,0); self.pause(r,1,1)
        for t in np.arange(2.1,6.2,.1):
            if self.absent_tick(r,t): break
        self.assertIsNotNone(r.reason)
        self.assertLessEqual(t,6.2)
        self.assertEqual(len(r.clips),1)

    def test_brief_no_hand_detection_does_not_end_a_word(self):
        r=self.make(); self.movement(r,0)
        self.absent_tick(r,1); self.absent_tick(r,1.1)
        self.assertEqual(r.inactivity,0)
        self.assertEqual(r.clips,[])
        self.movement(r,1.2)
        self.assertEqual(r.inactivity,0)

    def test_next_word_also_completes_after_hands_are_lowered(self):
        r=WordRecorder(0,countdown_seconds=0)
        self.movement(r,0,1.5)
        for t in np.arange(1.5,3.7,.1):
            if self.absent_tick(r,t): break
        self.assertIsNotNone(r.reason)
        self.assertEqual(len(r.clips),1)

    def test_static_first_sign_is_preserved_once(self):
        r=self.make()
        self.pause(r,0,7)
        self.assertEqual(len(r.clips),1); self.assertIsNotNone(r.reason)
        self.assertGreaterEqual(r.boundaries[0].end_seconds-r.boundaries[0].start_seconds,.6)
        self.assertEqual(r.boundaries[0].trigger,'word pause')

    def test_initial_resting_hands_count_idle_without_inventing_a_sign(self):
        r=self.make()
        for t in np.arange(0,3,.1):
            self.assertFalse(r.update(self.frame,MotionObservation(True,dt=.1,hands=('left',),resting=True),t))
        self.assertGreater(r.inactivity,2)
        self.assertIsNone(r.active_start)
        self.assertEqual(r.clips,[])

    def test_still_hand_starts_idle_timer_before_static_sign_is_ready(self):
        r=self.make()
        self.tick(r,0,hands=('left',))
        self.assertEqual(r.inactivity_started,0)
        self.tick(r,.1,hands=('left',))
        self.assertAlmostEqual(r.inactivity,.1)
        self.assertIsNone(r.active_start)
        self.pause(r,.2,1.8)
        self.assertEqual(len(r.clips),1)
        self.assertEqual(r.boundaries[0].inactivity_started_seconds,0)
        self.assertAlmostEqual(r.inactivity,2)
        self.assertEqual(self.pause(r,2.1,2.9),5)

    def test_movement_resets_idle_timer_during_initial_static_hold(self):
        r=self.make()
        self.pause(r,0,.2)
        self.assertGreater(r.inactivity,0)
        self.movement(r,.3,.4)
        self.assertEqual(r.inactivity,0)
        self.assertIsNone(r.inactivity_started)

    def test_temporary_tracking_failure_does_not_count_as_idle(self):
        r=self.make(); end=self.movement(r,0); self.pause(r,end,1.)
        before=r.inactivity
        self.tick(r,2.1,reliable=False); self.tick(r,2.2,reliable=False)
        self.assertEqual(r.inactivity,before); self.assertEqual(len(r.clips),0)
        self.tick(r,2.3)
        self.assertEqual(r.inactivity,before)
        self.assertIsNone(r.reason)
        for t in np.arange(2.4,3.6,.1): self.tick(r,t)
        self.assertEqual(len(r.clips),1)

    def test_one_reliably_tracked_hand_keeps_pause_timer_running(self):
        r=self.make(); end=self.movement(r,0); self.pause(r,end,1.)
        for t in np.arange(2.1,7,.1):
            if self.tick(r,t,hands=('left',)): break
        self.assertIsNotNone(r.reason); self.assertEqual(len(r.clips),1)
        self.assertGreaterEqual(r.inactivity+1e-8,5)
        self.assertFalse(r.warning)

    def test_real_motion_tracker_with_jitter_and_one_hand_completes_shared_timer(self):
        from webcam_test import create_sequence_recording
        r,tracker=create_sequence_recording(0,min_sign_seconds=.6)
        for t in np.arange(0,8,1/30):
            x=.3*min(t,1.)+.0025*np.sin(2*np.pi*7*t)
            positions={'left':np.full((21,2),x)}
            if t<1.2: positions['right']=np.full((21,2),x+.2)
            if r.update(self.frame,tracker.update(positions,t),t): break
        self.assertIsNotNone(r.reason)
        self.assertEqual(len(r.clips),1)
        self.assertGreaterEqual(r.inactivity,2)
        self.assertLess(t,4)

    def test_manual_recording_does_not_auto_stop_and_stop_is_idempotent(self):
        r=self.make(manual=True); end=self.movement(r,0); self.pause(r,end,9)
        self.assertIsNone(r.reason); self.assertEqual(len(r.clips),1)
        clips=r.stop(); self.assertEqual(len(clips),1); self.assertIs(r.stop(),clips)

    def test_manual_stop_during_sign_keeps_last_segment(self):
        r=self.make(); self.movement(r,0,1.5)
        self.assertEqual(len(r.stop()),1)

    def test_minimum_session_duration_delays_auto_stop(self):
        r=self.make(min_recording_seconds=9)
        end=self.movement(r,0); self.pause(r,end,6)
        self.assertIsNone(r.reason)
        self.pause(r,7.1,2.1); self.assertIsNotNone(r.reason)

    def test_safety_limits_are_explicitly_incomplete(self):
        r=self.make(memory_mb=.000001); self.assertTrue(self.tick(r,0))
        self.assertTrue(r.incomplete); self.assertIn('RAM limit',r.reason)
        r=self.make(max_recording_seconds=2)
        self.tick(r,0,reliable=False); self.assertTrue(self.tick(r,2,reliable=False))
        self.assertTrue(r.incomplete)

    def test_threshold_validation(self):
        for kwargs in ({'word_pause':5,'finish_pause':2},{'word_pause':5,'finish_pause':5},
                       {'max_recording_seconds':.5},{'countdown_seconds':-1}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError): self.make(**kwargs)

    def test_raw_recording_contains_idle_frames_but_clips_trim_them(self):
        r=self.make(); end=self.movement(r,0); self.pause(r,end,5.1)
        self.assertGreater(len(r.recording),len(r.clips[0]))
        for i in (0,len(r.clips[0])-1): np.testing.assert_array_equal(r.clips[0][i],self.frame)
        self.assertLess(r.boundaries[0].end_seconds,3.)

    def test_single_capture_countdown_and_manual_fallback(self):
        r=SingleRecorder(0,seconds=3,countdown_seconds=3)
        for t in np.arange(0,6.2,.1):
            if self.tick(r,t): break
        self.assertEqual(len(r.clips),1)
        self.assertAlmostEqual(r.started,3)
        self.assertGreaterEqual(len(r.clips[0]),30)

    def test_sentence_candidates_and_unreadable_recordings(self):
        self.assertEqual(compose_recorded_words([39,20,28]).en,'I have stomach pain and a fever.')
        self.assertIn('LOW CONFIDENCE',compose_recorded_words([23,28],uncertain=True).clarification)
        self.assertNotEqual(compose_recorded_words([7,33,4]).status,'candidate')
        for outcomes in ([],[{'clip':1,'error':'No hands'}]):
            self.assertEqual(recording_draft(outcomes).status,'clarification')
        self.assertEqual(recording_draft([],incomplete=True).status,'clarification')


if __name__=='__main__': unittest.main()
