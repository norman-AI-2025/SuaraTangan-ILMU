"""Independent V3 automatic sign-clip recognition. Webcam clips stay only in RAM."""
import argparse
import json
import platform
import time
from contextlib import ExitStack
from concurrent.futures import ThreadPoolExecutor
from collections import deque
import cv2
import numpy as np
from engine import Ensemble
from extractor import Extractor
from preview_tracking import PreviewTracker
from preview import draw_clear, render, SentenceToolbar
from positioning import correctly_framed, draw_positioning_guide
from sentence_engine import WordBuffer
from glosses import WORDS
from sequence_recorder import SequenceRecorder, WordRecorder, recording_draft
from hand_motion import MotionTracker

WINDOW = 'Suara Tangan V3'
WORD_PAUSE = 1.0
FINISH_PAUSE = 2.0
REPLAY_WINDOW = 'Captured clip review - P close, O next clip'


class CaptureFeedback:
    """Recent detector presence; these measurements are not sign confidence."""
    def __init__(self):
        self.samples=deque(maxlen=60)

    def update(self, detected):
        hand,pose,face=detected
        hands=hand.hand_landmarks
        self.samples.append((bool(hands),bool(pose.pose_landmarks)))
        n=len(self.samples)
        hand_rate=sum(row[0] for row in self.samples)/n
        body_rate=sum(row[1] for row in self.samples)/n
        outside=any(not (0<=p.x<=1 and 0<=p.y<=1) for group in hands for p in group)
        advice=('Keep signing hands visible' if not hands else
                'Move hands inside frame' if outside else
                'Include shoulders and torso' if not pose.pose_landmarks else
                'Intermittent hand tracking' if hand_rate<.8 else 'Hands and body detected')
        return (f'Capture: {len(hands)} hand(s) | recent hand presence {hand_rate:.0%} | '
                f'body {body_rate:.0%} | face {"seen" if face.face_landmarks else "not seen"} | {advice}')


def replay_index(timestamps, elapsed):
    """Use original capture timing rather than stretching every clip to a fixed FPS."""
    relative=np.asarray(timestamps)-timestamps[0]
    duration=relative[-1]+(float(np.median(np.diff(relative))) if len(relative)>1 else .1)
    return min(len(relative)-1,int(np.searchsorted(relative,elapsed%max(duration,.1),side='right')-1))


def prediction_feedback(result):
    """Expose measured extraction and model evidence, without changing scores."""
    rows=[]
    for member in result.get('members',[]):
        top=member['top_three'][0]
        rows.append((f"{member['architecture']}: {top['en']} {top['confidence']:.1%}",.6,(185,190,195)))
    quality=result.get('quality') or {}
    groups=quality.get('groups',{})
    if groups:
        text='Full-resolution clip detection: '
        text+=' | '.join(f"{name} {group['detection_percent']:.0f}%" for name,group in groups.items()
                        if group.get('detection_percent') is not None)
        rows.append((text,.6,(180,215,200)))
    if result.get('low_confidence'):
        rows.append(('Uncertain prediction: replay with P and retry; confidence is not measured accuracy.',.65,(80,210,255)))
    if int(result['top_three'][0]['label'])>=40:
        rows.append(('Model selected a sentence class; this result cannot be accepted as an individual word.',.65,(80,210,255)))
    return rows


def open_camera(index):
    cap=cv2.VideoCapture(index,cv2.CAP_AVFOUNDATION if platform.system()=='Darwin' else cv2.CAP_ANY)
    if not cap.isOpened():
        cap.release()
        raise RuntimeError('Cannot open camera. Allow Camera access for VS Code/Terminal in macOS Settings; try --camera 1 if needed.')
    return cap


def first_frame(cap, timeout=10):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        ok,frame=cap.read()
        if ok and frame is not None and frame.size:
            return frame
        time.sleep(.05)
    raise RuntimeError('Camera opened but delivered no frames for 10 seconds. Check permissions, camera index and other camera apps.')


def predict_clip(engine, extractor, *, frames=None, video=None, diagnostic=True, progress=None, cache_observer=None):
    started=time.perf_counter()
    if progress: progress('Extracting full-resolution landmarks')
    extracted=extractor.extract_video(video,with_diagnostics=diagnostic) if video else extractor.extract_frames(frames,with_diagnostics=diagnostic)
    cache,quality=extracted if diagnostic else (extracted,None)
    if cache_observer: cache_observer(cache)
    result=engine.predict(cache,progress=progress)
    result['total_latency_ms']=(time.perf_counter()-started)*1000
    result['base_shape']=list(cache.shape)
    if diagnostic: result['quality']=quality
    return result


def predict_sequence(engine,extractor,clips,*,progress=None):
    outcomes=[]
    for index,clip in enumerate(clips):
        def announce(stage):
            if progress: progress({'clip':index+1,'completed':index,'total':len(clips),'stage':stage})
        try:
            outcomes.append({'clip':index+1,'result':predict_clip(engine,extractor,frames=clip,diagnostic=True,progress=announce)})
        except ValueError as error:
            outcomes.append({'clip':index+1,'error':str(error),'quality':getattr(error,'diagnostics',None)})
        if progress: progress({'clip':index+1,'completed':index+1,'total':len(clips),'stage':'Word processed'})
    return outcomes


def create_sequence_recording(now, *, memory_mb=512, min_sign_seconds=1.2, motion_threshold=.12):
    """Record-button wiring for the current recorder and motion contracts."""
    return (SequenceRecorder(now,countdown_seconds=0,word_pause=WORD_PAUSE,finish_pause=FINISH_PAUSE,memory_mb=memory_mb,min_sign_seconds=min_sign_seconds),
            MotionTracker(threshold=motion_threshold))


def create_word_capture(now, *, memory_mb=512, min_sign_seconds=1.2, motion_threshold=.12):
    return (WordRecorder(now,countdown_seconds=0,word_pause=WORD_PAUSE,finish_pause=FINISH_PAUSE,memory_mb=memory_mb,min_sign_seconds=min_sign_seconds),
            MotionTracker(threshold=motion_threshold))


def sequence_status(sequence, now):
    remaining=max(0,sequence.finish_pause-sequence.inactivity)
    text=(f'RECORDING SEQUENCE | {sequence.duration(now):.1f}s | '
          f'idle {sequence.inactivity:.1f}s / {sequence.finish_pause:g}s | '
          f'word boundary {sequence.word_pause:g}s | {len(sequence.clips)} clips | '
          f'RAM {sequence.nbytes/1024**2:.0f} MiB')
    if sequence.warning: return text+' | TRACKING: '+sequence.warning
    if sequence.motion is not None and sequence.motion.hands_absent:
        text+=' | NO HANDS = PAUSE'
    elif sequence.motion is not None and sequence.motion.resting:
        text+=' | RESTING HANDS = PAUSE'
    elif sequence.motion is not None and sequence.motion.reliable and not sequence.motion.moving:
        text+=' | STILL HANDS = PAUSE'
    return text+f' | {remaining:.1f}s until finish'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--video',help='MP4: original notebook extraction and actual ensemble inference')
    parser.add_argument('--camera',type=int,default=0)
    parser.add_argument('--cache',help='Original Colab (64,243) .npy cache')
    parser.add_argument('--headless',action='store_true',help='Run inference without GUI; camera captures --seconds in RAM')
    parser.add_argument('--seconds',type=float,default=3)
    parser.add_argument('--manual',action='store_true',help='Enable SPACE manual isolated-word recording fallback')
    parser.add_argument('--settle-seconds',type=float,default=.8,help='Legacy compatibility option; word boundaries use the 1-second pause')
    parser.add_argument('--min-sign-seconds',type=float,default=1.2,help='Minimum clip duration before pause-based stop')
    parser.add_argument('--motion-threshold',type=float,default=.12,help='Hand XY motion in normalized image units/second (capture heuristic)')
    parser.add_argument('--preview-width',type=int,default=960,help='Display-only detection width; original inference frames are unchanged')
    parser.add_argument('--max-seconds',type=float,default=10,help='Recording safety limit (not preprocessing)')
    parser.add_argument('--max-memory-mb',type=float,default=512,help='RAM limit; no video files written')
    args=parser.parse_args()
    if min(args.seconds,args.max_seconds,args.max_memory_mb,args.settle_seconds,args.min_sign_seconds,args.motion_threshold,args.preview_width)<=0:
        parser.error('Durations and memory limit must be positive')
    # Report the actual winner; filtering sentence classes can hide model failure.
    engine=Ensemble(words_only=False)
    if args.cache:
        print(json.dumps(engine.predict(np.load(args.cache,allow_pickle=False)),indent=2))
        return
    with ExitStack() as stack:
        extractor=Extractor(); stack.callback(extractor.close)
        result=None
        if args.video:
            result=predict_clip(engine,extractor,video=args.video)
            print(json.dumps(result,indent=2),flush=True)
            if args.headless: return
            cap=cv2.VideoCapture(args.video)
        else:
            cap=open_camera(args.camera)
        stack.callback(cap.release)
        frame=first_frame(cap)
        print('Camera/video ready:',frame.shape,flush=True)
        if args.headless:
            frames=[frame]; size=frame.nbytes
            deadline=time.monotonic()+min(args.seconds,args.max_seconds)
            while time.monotonic()<deadline and size+frame.nbytes<=args.max_memory_mb*1024**2:
                ok,next_frame=cap.read()
                if ok and next_frame is not None:
                    frames.append(next_frame); size+=next_frame.nbytes
            print('Captured in RAM:',len(frames),'frames',flush=True)
            print(json.dumps(predict_clip(engine,extractor,frames=frames),indent=2),flush=True)
            return
        stack.callback(cv2.destroyAllWindows)
        # Separate detector instances: GUI preview and inference must never share Tasks.
        inference_extractor=Extractor(); stack.callback(inference_extractor.close)
        preview_tracker=PreviewTracker(); stack.callback(preview_tracker.close)
        executor=stack.enter_context(ThreadPoolExecutor(max_workers=1))
        pending=None; ignore_pending=False
        cv2.namedWindow(WINDOW,cv2.WINDOW_NORMAL); cv2.resizeWindow(WINDOW,1280,900)
        next_button=SentenceToolbar()
        cv2.setMouseCallback(WINDOW,next_button.on_mouse)
        word_buffer=WordBuffer()
        accepted_current=False
        chosen=0
        sequence=None
        sequence_motion=None
        single_capture=None
        single_motion=None
        sequence_outcomes=None
        sequence_candidate=None
        sequence_confirmed=False
        sequence_reason=''
        pending_kind='single'
        feedback=CaptureFeedback()
        review_clips=[]; review_times=[]; replaying=False; review_selected=0; replay_started=0.
        manual_times=[]
        frames=[]; size=0; recording=False; show_landmarks=True
        started=time.monotonic()
        preview_announced=False
        controls='N Next word | A accept | G Make sentence | V Record | P replay | O next replay clip | R reset | L landmarks | Q exit'
        message='Next word: capture one sign, Accept word, repeat, then Make sentence. Record: automatic multi-word session.'

        def classify():
            nonlocal pending,ignore_pending,result,message,frames,size,recording,review_clips,review_times
            recording=False
            message='Processing sign - live preview continues...'
            ignore_pending=False
            pending=executor.submit(predict_clip,engine,inference_extractor,frames=frames)
            review_clips=[frames] if frames else []
            review_times=[manual_times.copy()] if frames else []
            frames=[]; size=0

        def retain_review(recorder):
            nonlocal review_clips,review_times
            review_clips=list(recorder.clips)
            review_times=[recorder.timestamps[b.start_index:b.stop_index] for b in recorder.boundaries]

        def clear_review():
            nonlocal replaying,review_clips,review_times,review_selected
            if replaying: cv2.destroyWindow(REPLAY_WINDOW)
            replaying=False; review_clips=[]; review_times=[]; review_selected=0

        def accept_current():
            nonlocal accepted_current
            if result is not None and not accepted_current:
                label=int(result['top_three'][chosen]['label'])
                if not 0<=label<40:
                    raise ValueError('A sentence was predicted. Record one complete word or choose a word alternative.')
                word_buffer.add(label)
                accepted_current=True

        def continue_capture():
            nonlocal recording,frames,size,result,message,ignore_pending,accepted_current,chosen,sequence_outcomes,sequence_candidate,sequence_confirmed,single_capture,single_motion,sequence,sequence_motion
            recording=False; frames=[]; size=0; result=None
            clear_review()
            message='Ready for next word - accepted words remain in buffer'
            ignore_pending=True; accepted_current=False; chosen=0
            single_capture=None; single_motion=None; sequence=None; sequence_motion=None
            word_buffer.invalidate()
            sequence_outcomes=None; sequence_candidate=None; sequence_confirmed=False

        def stop_sequence():
            nonlocal sequence,pending,pending_kind,ignore_pending,message,sequence_reason
            clips=sequence.stop(sequence.reason or 'Stopped by user')
            retain_review(sequence)
            sequence_reason=sequence.reason or 'Stopped by user'
            message=(sequence.reason or '')+' - extracting words...'
            print(message,flush=True)
            pending_kind='sequence'; ignore_pending=False
            pending=executor.submit(predict_sequence,engine,inference_extractor,clips)
            sequence=None

        while True:
            if pending is not None and pending.done():
                try:
                    completed=pending.result()
                    if not ignore_pending:
                        accepted_current=False; chosen=0
                        if pending_kind=='sequence':
                            sequence_outcomes=completed; sequence_confirmed=False
                            sequence_candidate=recording_draft(completed,incomplete='limit' in sequence_reason.lower())
                            result=None
                            message='Recording complete - words extracted and sentence generated automatically'
                            print(json.dumps({'words_read':completed,'unaccepted_sentence_draft':sequence_candidate.__dict__},ensure_ascii=False,indent=2),flush=True)
                        else:
                            result=completed
                            message='LOW CONFIDENCE - please retry' if result['low_confidence'] else 'Predicted sign (owner-supplied vocabulary)'
                            print(json.dumps(result,indent=2),flush=True)
                except ValueError as error:
                    if not ignore_pending: result=None; message=str(error)
                pending=None
                pending_kind='single'
            # Only the live overlay/activity detector is downscaled. Full-resolution
            # frames are buffered and extracted again with the notebook pipeline.
            display=cv2.resize(frame,(args.preview_width,round(frame.shape[0]*args.preview_width/frame.shape[1])))
            detect_started=time.perf_counter()
            detected=preview_tracker.detect(display)
            capture_feedback=feedback.update(detected)
            preview_ms=(time.perf_counter()-detect_started)*1000
            if sequence is not None:
                now=time.monotonic()
                if sequence.update(frame,sequence_motion.observe(detected,now),now):
                    stop_sequence()
            if single_capture is not None:
                now=time.monotonic()
                if single_capture.update(frame,single_motion.observe(detected,now),now):
                    retain_review(single_capture)
                    if single_capture.clips:
                        pending=executor.submit(predict_clip,engine,inference_extractor,frames=single_capture.clips[0])
                        pending_kind='single'; ignore_pending=False
                        message='Recognising one word...'
                    else: message=single_capture.reason or 'No valid word captured. Click Next word to try again.'
                    single_capture=None; single_motion=None
            if recording:
                if size+frame.nbytes>args.max_memory_mb*1024**2 or time.monotonic()-started>=args.max_seconds:
                    classify()
                else:
                    frames.append(frame.copy()); size+=frame.nbytes
                    manual_times.append(time.monotonic())
            if show_landmarks:
                draw_clear(display,detected)
            draw_positioning_guide(display,correctly_framed(detected))
            status=f'{"RECORDING" if recording else "STOPPED"} | buffered frames: {len(frames)}'
            if single_capture is not None:
                status=('SINGLE WORD: signing; pause 1 second to recognise' if single_capture.armed else 'SINGLE WORD: waiting for you to sign')
                status+=f' | still {single_capture.inactivity:.1f}s / 1s'
                if single_capture.warning: status+=' | '+single_capture.warning
            elif result is not None: status='Word result paused - Accept word to keep it; Next word captures another'
            if sequence is not None:
                status=sequence_status(sequence,time.monotonic())
            extra=[]
            extra.append((capture_feedback,.6,(180,215,200)))
            if review_clips:
                extra.append((f'P: replay exact captured clip | O: next clip | {len(review_clips)} clip(s) retained in RAM',.6,(185,190,195)))
            if sequence is not None:
                extra.append((f'RECORD: still {sequence.inactivity:.1f}s | word boundary 1s | finish 2s | captured words {len(sequence.clips)}',.9,(100,230,255)))
                if sequence.motion:
                    movement='NO HANDS (pause)' if sequence.motion.hands_absent else ('MOVING' if sequence.motion.moving else 'STILL')
                    extra.append((f'Motion {sequence.motion.magnitude:.3f} | '+movement+(' | '+sequence.warning if sequence.warning else ''),.7,(80,210,255)))
            if sequence_outcomes is not None:
                extra.append((sequence_reason,.6,(185,190,195)))
                read=[]
                for item in sequence_outcomes:
                    if 'error' in item: read.append(f"{item['clip']}: unreadable")
                    else:
                        top=item['result']['top_three'][0]
                        warning=' [UNCERTAIN]' if item['result']['low_confidence'] else ''
                        read.append(f"{item['clip']}: {top['ms']} / {top['en']} ({top['confidence']:.0%}){warning}")
                extra.append(('Words read (unaccepted proposals): '+(' | '.join(read) or '(none)'),.7,(100,230,255)))
                if sequence_candidate and word_buffer.candidate is None:
                    if sequence_candidate.status=='candidate':
                        extra.extend([(('FINAL SENTENCE - CONFIRMED: ' if sequence_confirmed else 'FINAL SENTENCE - candidate, press Y to confirm: ')+sequence_candidate.en,.9,(100,255,140) if sequence_confirmed else (80,210,255)),
                                      (sequence_candidate.ms,.8,(235,235,235))])
                        if sequence_candidate.clarification:
                            extra.append((sequence_candidate.clarification,.7,(80,210,255)))
                    else:
                        extra.append(('Recording clarification: '+sequence_candidate.clarification,.7,(80,210,255)))
            if result:
                selected=result['top_three'][chosen]
                extra.append((f"Selected: {selected['ms']} / {selected['en']}"+(' [ACCEPTED]' if accepted_current else ' [1/2/3 selects alternative]'),.7,(100,230,255)))
                extra.extend(prediction_feedback(result))
            buffer_text=' | '.join(f"{'>' if i==word_buffer.selected else ''}{i+1}:{WORDS[w][0]}" for i,w in enumerate(word_buffer.words)) or '(empty)'
            extra.append(('Accepted words: '+buffer_text,.75,(200,240,210)))
            extra.append(('J/K select word | [ / ] reorder | D delete selected | B remove last | C clear',.6,(185,190,195)))
            candidate=word_buffer.candidate
            if candidate:
                if candidate.status=='candidate':
                    extra.extend([(('CONFIRMED' if word_buffer.confirmed else 'CANDIDATE - confirm speaker and meaning with Y')+': '+candidate.en,.85,(100,255,140) if word_buffer.confirmed else (80,210,255)),
                                  (candidate.ms,.85,(235,235,235))])
                else:
                    extra.append(('Clarification needed: '+candidate.clarification,.75,(80,210,255)))
            display=render(display,message,status,controls,result,preview_ms,extra)
            display=next_button.draw(display,pause_seconds=WORD_PAUSE,finish_seconds=FINISH_PAUSE,has_result=result is not None,accepted=accepted_current,has_words=bool(word_buffer.words),can_confirm=bool((candidate and candidate.status=='candidate' and not word_buffer.confirmed) or (sequence_candidate and sequence_candidate.status=='candidate' and not sequence_confirmed)),busy=pending is not None or recording or sequence is not None or single_capture is not None,allow_record=not args.video,sequence_live=sequence is not None,word_live=single_capture is not None,can_next=not args.video)
            cv2.imshow(WINDOW,display)
            if replaying:
                if cv2.getWindowProperty(REPLAY_WINDOW,cv2.WND_PROP_VISIBLE)<1:
                    replaying=False
                else:
                    index=replay_index(review_times[review_selected],time.monotonic()-replay_started)
                    review=review_clips[review_selected][index].copy()
                    review=cv2.resize(review,(960,round(review.shape[0]*960/review.shape[1])))
                    cv2.putText(review,f'REPLAY {review_selected+1}/{len(review_clips)} | frame {index+1} | P close / O next',
                                (15,30),cv2.FONT_HERSHEY_SIMPLEX,.65,(80,230,255),2,cv2.LINE_AA)
                    cv2.imshow(REPLAY_WINDOW,review)
            if not preview_announced:
                print('Live preview displayed. '+controls,flush=True)
                preview_announced=True
            key=cv2.waitKey(30 if args.video else 1)&0xff
            if key==ord('q') or cv2.getWindowProperty(WINDOW,cv2.WND_PROP_VISIBLE)<1: break
            if key==ord('l'): show_landmarks=not show_landmarks
            if key==ord('p') and review_clips:
                if replaying:
                    cv2.destroyWindow(REPLAY_WINDOW); replaying=False
                else:
                    replaying=True; replay_started=time.monotonic()
                    cv2.namedWindow(REPLAY_WINDOW,cv2.WINDOW_NORMAL)
            if key==ord('o') and replaying:
                review_selected=(review_selected+1)%len(review_clips)
                replay_started=time.monotonic()
            action=next_button.action
            next_button.action=None
            if key==ord('r'):
                sequence=None; sequence_outcomes=None; sequence_candidate=None
                continue_capture()
            if (key==ord('v') or action=='record') and pending is None and not recording and not args.video:
                if sequence is not None: stop_sequence()
                else:
                    clear_review()
                    single_capture=None; single_motion=None
                    result=None; accepted_current=False; chosen=0
                    sequence_outcomes=None; sequence_candidate=None; sequence_confirmed=False; word_buffer.invalidate()
                    sequence,sequence_motion=create_sequence_recording(time.monotonic(),memory_mb=args.max_memory_mb,min_sign_seconds=args.min_sign_seconds,motion_threshold=args.motion_threshold)
                    message='Recording: still hands OR no hands = pause. 1s captures a word; 2s finishes.'
            if key in (ord('1'),ord('2'),ord('3')) and result and not accepted_current:
                chosen=key-ord('1')
            if pending is None and not recording and sequence is None and single_capture is None:
                try:
                    if key==ord('a') or action=='add':
                        accept_current(); message='Word accepted into buffer'
                    if (action=='next' or key==ord('n')) and not args.video:
                        continue_capture()
                        single_capture,single_motion=create_word_capture(time.monotonic(),memory_mb=args.max_memory_mb,min_sign_seconds=args.min_sign_seconds,motion_threshold=args.motion_threshold)
                        message='Waiting for ONE word. Sign, then pause 1 second. Review and Accept word to keep it.'
                    if key==ord('g') or action=='generate':
                        generated=word_buffer.generate()
                        message='Review candidate before confirming' if generated.status=='candidate' else generated.clarification
                    if key==ord('y') or action=='confirm':
                        if sequence_outcomes is not None and word_buffer.candidate is None:
                            if sequence_candidate is None or sequence_candidate.status!='candidate':
                                raise ValueError('Resolve the recording clarification before confirming a sentence.')
                            sequence_confirmed=True
                            print(json.dumps({'confirmed':True,'source':'recorded_sequence','en':sequence_candidate.en,'ms':sequence_candidate.ms},ensure_ascii=False),flush=True)
                        else:
                            word_buffer.confirm()
                            print(json.dumps({'confirmed':True,'en':word_buffer.candidate.en,'ms':word_buffer.candidate.ms,'word_ids':word_buffer.words},ensure_ascii=False),flush=True)
                        message='Sentence explicitly confirmed by user'
                    if key==ord('b'): word_buffer.remove()
                    if key==ord('d'): word_buffer.remove(word_buffer.selected)
                    if key==ord('c'): word_buffer.clear(); message='Word buffer cleared'
                    if key==ord('j'): word_buffer.selected=max(0,word_buffer.selected-1)
                    if key==ord('k'): word_buffer.selected=min(max(0,len(word_buffer.words)-1),word_buffer.selected+1)
                    if key==ord('['): word_buffer.move(-1)
                    if key==ord(']'): word_buffer.move(1)
                except ValueError as error:
                    message=str(error)
            if key==ord(' ') and args.manual and not args.video and pending is None and result is None and sequence is None and single_capture is None:
                if recording: classify()
                else:
                    clear_review(); manual_times=[]
                    recording=True; frames=[]; size=0; result=None; started=time.monotonic(); message='Recording - SPACE to classify'
            ok,new_frame=cap.read()
            if ok and new_frame is not None and new_frame.size:
                frame=new_frame
            elif args.video:
                cap.set(cv2.CAP_PROP_POS_FRAMES,0)
                ok,new_frame=cap.read()
                if not ok: raise RuntimeError('Video preview could not restart')
                frame=new_frame
            else:
                # Never silently exit on AVFoundation startup/transient read failures.
                # Pump GUI events while retrying; do not record duplicate stale frames.
                deadline=time.monotonic()+10
                while True:
                    if cv2.waitKey(20)&0xff==ord('q'): return
                    ok,new_frame=cap.read()
                    if ok and new_frame is not None and new_frame.size:
                        frame=new_frame; break
                    if time.monotonic()>deadline: raise RuntimeError('Camera stopped delivering frames for 10 seconds')


if __name__=='__main__':
    try:
        main()
    except (RuntimeError,ValueError,OSError) as error:
        raise SystemExit(f'ERROR: {error}') from error
