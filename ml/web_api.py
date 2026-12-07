"""Loopback browser bridge to the unchanged V3 pipeline. Camera clips stay in RAM."""
import argparse
from dataclasses import asdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
import threading
import time

import cv2
import numpy as np
try:
    from engine import Ensemble
except ImportError as error:
    if "application control policy has blocked this file" not in str(error).lower():
        raise
    raise SystemExit(
        f"BIM recognition cannot start: {error}\n"
        "Windows Application Control blocked a native recognition dependency. "
        "Ask the device administrator to review the CodeIntegrity Operational log "
        "and approve the dependency, or use a laptop where it is permitted."
    ) from None
from extractor import Extractor
from preview_tracking import PreviewTracker
from sentence_engine import generate_sentence
from ilmu_language import configuration, match_text, refine_sentence, compose_text, analyze_text
from preview import HAND_EDGES, POSE_EDGES
from positioning import correctly_framed
from diagnostics import select_hands
from webcam_test import (CaptureFeedback, create_sequence_recording, create_word_capture,
                         predict_sequence, predict_clip)
from sequence_recorder import RamClip, recording_draft
from urllib.parse import parse_qs, urlsplit


class BrowserSession:
    def __init__(self, mode, deferred=False):
        if mode not in ('word','sequence'): raise ValueError('Unknown capture mode')
        self.recorder,self.motion=(create_word_capture if mode=='word' else create_sequence_recording)(time.monotonic(),memory_mb=256)
        self.feedback=CaptureFeedback()
        self.touched=time.monotonic()
        self.outcomes=None
        self.deferred=bool(deferred)
        self.completed=False
        self.samples=RamClip()
        self.video_origin=None
        self.last_video_time=None
        self.recognized=[]
        self.tracker=None

    def close(self):
        if self.tracker is not None:
            self.tracker.close()
            self.tracker=None

    def detect_preview(self, frame):
        if self.tracker is None: self.tracker=PreviewTracker(face_interval_seconds=.1)
        return self.tracker.detect(frame)

    def finish(self, engine, extractor):
        if not self.completed:
            self.recorder.stop()
            if not self.deferred:
                self.outcomes=predict_sequence(engine,extractor,self.recorder.clips)
            self.completed=True
            self.close()
        return self.response()

    def response(self):
        r=self.recorder
        return {'done':self.completed,'state':r.state.value,
                'inactivity':r.inactivity,'warning':r.warning,'reason':r.reason,
                'word_pause':r.word_pause,'finish_pause':r.finish_pause,
                'clips':len(r.clips),'outcomes':self.outcomes,'incomplete':r.incomplete,
                'needs_samples':self.deferred and self.completed and self.outcomes is None and bool(r.clips) and not r.incomplete,
                'capture_range':([max(0.,r.timestamps[r.boundaries[0].start_index]-self.video_origin),
                                  max(0.,r.timestamps[r.boundaries[0].stop_index-1]-self.video_origin)]
                                 if r.boundaries and self.video_origin is not None else None),
                'capture_ranges':([[max(0.,r.timestamps[b.start_index]-self.video_origin),
                                    max(0.,r.timestamps[b.stop_index-1]-self.video_origin)] for b in r.boundaries]
                                  if self.video_origin is not None else []),
                'sentence':asdict(recording_draft(self.outcomes,incomplete=r.incomplete)) if self.outcomes is not None else None,
                'review':[{'timestamps':[t-r.timestamps[b.start_index] for t in r.timestamps[b.start_index:b.stop_index]]}
                          for b in r.boundaries]}

    def compose(self):
        """Finalize all recorded words using the shared, current sentence formula."""
        if not self.completed or self.outcomes is None:
            raise ValueError('Finish recognizing every recorded word before making a sentence')
        if len(self.outcomes)!=len(self.recorder.clips):
            raise ValueError('Every recorded word must be recognized before making a sentence')
        return asdict(recording_draft(self.outcomes,incomplete=self.recorder.incomplete))


class Bridge:
    def __init__(self):
        self.engine=Ensemble(words_only=False)
        self.extractor=Extractor()
        self.sessions={}
        self.lock=threading.Lock()

    def expire(self):
        now=time.monotonic()
        for key in list(self.sessions):
            if now-self.sessions[key].touched>600:
                self.sessions.pop(key).close()


class LocalServer(ThreadingHTTPServer):
    def service_actions(self):
        if self.bridge.lock.acquire(blocking=False):
            try: self.bridge.expire()
            finally: self.bridge.lock.release()


def preview_overlay(detected):
    """Display coordinates only; never used as recognition input."""
    groups=[]
    for side,(_,points) in select_hands(detected[0]).items():
        groups.append({'id':side,'points':[[p.x,p.y] for p in points], 'edges':HAND_EDGES,'color':'#5de99b'})
    for points in detected[1].pose_landmarks:
        edges=[(a,b) for a,b in POSE_EDGES if points[a].visibility>=.5 and points[b].visibility>=.5]
        groups.append({'id':'pose','points':[[p.x,p.y] for p in points], 'edges':edges,'color':'#c0a8ef'})
    return groups


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_): pass  # Do not log frames or conversation content.

    def reply(self, value, status=200, mime='application/json'):
        data=json.dumps(value,allow_nan=False).encode() if mime=='application/json' else value
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(data)

    def handle_request(self):
        # Requests arrive through the local Vite or deployed Vercel proxy.
        origin=self.headers.get('Origin')
        if origin and origin not in ('http://127.0.0.1:5173','http://localhost:5173',
                                     'https://suara-tangan-ilmu.vercel.app'):
            self.reply({'error':'Origin not allowed'},403); return
        size=int(self.headers.get('Content-Length','0'))
        if size<0 or size>12*1024**2: self.reply({'error':'Frame/request too large'},413); return
        body=self.rfile.read(size)
        path=self.path.split('?')[0].strip('/').split('/')
        if path[:2]!=['api','bim']: self.reply({'error':'Not found'},404); return
        # A slow inference must not make the UI think that the service went offline.
        if self.command=='GET' and path[2:]==['health']:
            self.reply({'ready':True,'service':'suara-tangan-bim'}); return
        # Language requests must never hold the recognition/session lock while
        # waiting on a remote provider. No frames or session data go to ILMU.
        if self.command=='GET' and path[2:]==['language','status']:
            self.reply(configuration()); return
        if self.command=='POST' and path[2:3]==['language']:
            if size>100000: raise ValueError('Language request too large')
            document=json.loads(body)
            if not isinstance(document,dict): raise ValueError('Expected a JSON object')
            if path[3:]==['match']:
                self.reply(match_text(document)); return
            if path[3:]==['semantics']:
                self.reply(analyze_text(document)); return
            if path[3:]==['compose']:
                self.reply(compose_text(document)); return
            if path[3:]==['refine']:
                self.reply(refine_sentence(document)); return
            self.reply({'error':'Not found'},404); return
        with self.server.bridge.lock:
            bridge=self.server.bridge
            bridge.expire()
            if self.command=='POST' and path[2:]==['compose']:
                document=json.loads(body)
                ids=document['words']
                if not isinstance(ids,list) or len(ids)>12: raise ValueError('Use at most 12 accepted words')
                self.reply(asdict(generate_sentence(ids,document.get('groups')))); return
            if self.command=='POST' and path[2:]==['sessions']:
                if len(bridge.sessions)>=4: self.reply({'error':'Too many active captures. Close a capture and retry.'},429); return
                settings=json.loads(body)
                session=BrowserSession(settings['mode'],settings.get('deferred',False))
                token=secrets.token_urlsafe(24); bridge.sessions[token]=session
                self.reply({'id':token}); return
            if len(path)<4 or path[2]!='sessions': self.reply({'error':'Not found'},404); return
            token=path[3]
            if token not in bridge.sessions: self.reply({'error':'Capture expired. Start again.'},404); return
            session=bridge.sessions[token]; session.touched=time.monotonic()
            if self.command=='DELETE' and len(path)==4:
                bridge.sessions.pop(token).close(); self.reply({'closed':True}); return
            if self.command=='GET' and len(path)==7 and path[4]=='review':
                clip=int(path[5]); index=int(path[6])
                if not 0<=clip<len(session.recorder.clips): raise ValueError('Invalid clip')
                frames=session.recorder.clips[clip]
                if not 0<=index<len(frames): raise ValueError('Invalid review frame')
                ok,encoded=cv2.imencode('.jpg',frames[index])
                if not ok: raise ValueError('Review encoding failed')
                self.reply(encoded.tobytes(),mime='image/jpeg'); return
            if self.command=='POST' and path[4:]==['stop']:
                self.reply(session.finish(bridge.engine,bridge.extractor)); return
            if self.command=='POST' and path[4:]==['compose']:
                self.reply(session.compose()); return
            if self.command=='POST' and path[4:]==['sample']:
                if not session.deferred or not session.completed or not session.recorder.clips or session.recorder.incomplete:
                    raise ValueError('No completed word is ready for recognition')
                if len(session.samples)>=64: raise ValueError('A word uses exactly 64 samples')
                clip=int(parse_qs(urlsplit(self.path).query).get('clip',[str(len(session.recognized))])[0])
                if clip!=len(session.recognized) or clip>=len(session.recorder.clips):
                    raise ValueError('Upload the next recorded word in order')
                frame=cv2.imdecode(np.frombuffer(body,np.uint8),cv2.IMREAD_COLOR)
                if frame is None: raise ValueError('Invalid recorded frame')
                if not session.samples.append(frame,session.recorder.limit-session.recorder.nbytes-session.samples.nbytes):
                    raise ValueError('Recorded word exceeds memory limit. Please record a shorter word.')
                self.reply({'samples':len(session.samples)}); return
            if self.command=='POST' and path[4:]==['recognize']:
                clip=int(parse_qs(urlsplit(self.path).query).get('clip',[str(len(session.recognized))])[0])
                if session.deferred and (session.outcomes is not None or 0<=clip<len(session.recognized)):
                    self.reply(session.response()); return
                if not session.deferred or len(session.samples)!=64:
                    raise ValueError('Upload 64 recorded samples before recognition')
                if clip!=len(session.recognized) or clip>=len(session.recorder.clips):
                    raise ValueError('Recognize recorded words in order')
                if session.outcomes is None:
                    try:
                        result=predict_clip(bridge.engine,bridge.extractor,frames=session.samples)
                        session.recognized.append({'clip':clip+1,'result':result})
                    except ValueError as error:
                        session.recognized.append({'clip':clip+1,'error':str(error)})
                    session.samples=RamClip()
                    if len(session.recognized)==len(session.recorder.clips):
                        session.outcomes=session.recognized.copy()
                self.reply(session.response()); return
            if self.command=='POST' and path[4:] in (['frame'],['preview']):
                if session.completed: self.reply(session.response()); return
                frame=cv2.imdecode(np.frombuffer(body,np.uint8),cv2.IMREAD_COLOR)
                if frame is None: raise ValueError('Invalid camera frame')
                if frame.shape[0]*frame.shape[1]>4096*2160: raise ValueError('Frame dimensions too large')
                width=min(640,frame.shape[1])
                preview=(frame if width==frame.shape[1] else
                         cv2.resize(frame,(width,round(frame.shape[0]*width/frame.shape[1])),interpolation=cv2.INTER_AREA))
                detected=session.detect_preview(preview)
                if path[4:]==['preview']:
                    self.reply({'positioned':correctly_framed(detected)})
                    return
                now=time.monotonic()
                if session.deferred:
                    timestamp=float(parse_qs(urlsplit(self.path).query).get('time',['nan'])[0])
                    if not np.isfinite(timestamp) or timestamp<0 or timestamp>120:
                        raise ValueError('Invalid camera timestamp')
                    if session.last_video_time is not None and timestamp<=session.last_video_time:
                        raise ValueError('Camera timestamps must increase')
                    if session.video_origin is None: session.video_origin=now-timestamp
                    session.last_video_time=timestamp
                    now=session.video_origin+timestamp
                feedback=session.feedback.update(detected)
                done=session.recorder.update(frame,session.motion.observe(detected,now),now)
                response=session.finish(bridge.engine,bridge.extractor) if done else session.response()
                response['feedback']=feedback
                response['overlay']=preview_overlay(detected)
                response['positioned']=correctly_framed(detected)
                self.reply(response); return
            self.reply({'error':'Not found'},404)

    def dispatch(self):
        try: self.handle_request()
        except (ValueError,KeyError,TypeError,IndexError) as error:
            self.reply({'error':str(error)},400)
        except (BrokenPipeError,ConnectionResetError): pass
        except Exception:
            self.reply({'error':'Recognition failed. Retry the capture; check the local Python service.'},500)

    do_GET=dispatch
    do_POST=dispatch
    do_DELETE=dispatch


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port',type=int,default=18765)
    args=parser.parse_args()
    bridge=Bridge()
    server=LocalServer(('0.0.0.0',args.port),Handler)
    server.bridge=bridge
    print(f'BIM inference listening on 0.0.0.0:{args.port}',flush=True)
    try: server.serve_forever()
    finally:
        server.server_close()
        for session in bridge.sessions.values(): session.close()
        bridge.sessions.clear(); bridge.extractor.close()


if __name__=='__main__': main()
