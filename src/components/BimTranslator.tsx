import { useEffect, useRef, useState } from 'react';
import { bimRequest, releaseCapture, type CaptureResponse, type LandmarkOverlay, type BimSentence } from '../services/bimRecognition';
import { Camera, Square } from 'lucide-react';
import { BrowserWordRecording, uploadRecordedWord } from '../services/recordedWord';
import { CameraStage } from './CameraStage';
import { LoadingIndicator } from './LoadingIndicator';
import type { PatientCandidate } from '../mock';

export function BimTranslator({ stream, cameraError, onCandidate }: { stream: MediaStream | null; cameraError: string; onCandidate: (candidate: PatientCandidate) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef('');
  const recording = useRef<BrowserWordRecording | null>(null);
  const generation = useRef(0);
  const active = useRef(false);
  const stopRequested = useRef(false);
  const [overlay, onOverlay] = useState<LandmarkOverlay>([]);
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'processing'>('idle');
  const [serviceReady, setServiceReady] = useState(false);
  const [serviceChecked, setServiceChecked] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [fps, setFps] = useState(0);
  const [progress, setProgress] = useState(0);
  const [processingLabel, setProcessingLabel] = useState('Finishing your recording…');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<CaptureResponse | null>(null);
  const [positioned, setPositioned] = useState(false);
  const busy = phase === 'starting' || phase === 'processing';

  useEffect(() => {
    setCameraReady(false);
    if (video.current) video.current.srcObject = stream;
  }, [stream]);
  useEffect(() => {
    const source = video.current;
    if (!source || !cameraReady) return;
    let callback = 0, disposed = false;
    let started = 0, frames = 0;
    const measure = (now: number, metadata: VideoFrameCallbackMetadata) => {
      if (disposed) return;
      if (!started) { started = now; frames = metadata.presentedFrames; }
      if (now - started >= 1000) {
        setFps(Math.round((metadata.presentedFrames - frames) * 1000 / (now - started)));
        started = now; frames = metadata.presentedFrames;
      }
      callback = source.requestVideoFrameCallback(measure);
    };
    if (source.requestVideoFrameCallback) callback = source.requestVideoFrameCallback(measure);
    else setFps(Math.round(stream?.getVideoTracks()[0]?.getSettings().frameRate ?? 0));
    return () => { disposed = true; if (callback) source.cancelVideoFrameCallback(callback); };
  }, [cameraReady, stream]);
  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    const check = async () => {
      let ready = false;
      try {
        const response = await fetch('/api/bim/health', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]) });
        const health = await response.json();
        ready = response.ok && health.ready && health.service === 'suara-tangan-bim';
      } catch { /* Recoverable connection status is shown below. */ }
      if (!disposed) { setServiceReady(ready); setServiceChecked(true); }
    };
    void check();
    const timer = window.setInterval(() => void check(), 4000);
    return () => { disposed = true; controller.abort(); window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    setPositioned(false);
    if (phase !== 'idle' || !cameraReady || !serviceReady || !stream) return;
    let disposed = false;
    let previewSession = '';
    const canvas = document.createElement('canvas');
    const update = async () => {
      try {
        const created = await bimRequest<{ id: string }>('sessions', { mode: 'sequence' });
        previewSession = created.id;
        if (disposed) { releaseCapture(previewSession); return; }
        while (!disposed) {
          const began = performance.now();
          const source = video.current;
          if (!source?.videoWidth || !source.videoHeight) break;
          const width = Math.min(640, source.videoWidth);
          const height = Math.round(source.videoHeight * width / source.videoWidth);
          if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
          canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .8));
          if (disposed || !blob) break;
          const result = await bimRequest<{ positioned: boolean }>(`sessions/${previewSession}/preview`, blob);
          if (!disposed) setPositioned(result.positioned);
          await new Promise(resolve => window.setTimeout(resolve, Math.max(0, 1000 / 60 - (performance.now() - began))));
        }
      } catch { if (!disposed) setPositioned(false); }
      finally { if (previewSession) releaseCapture(previewSession); }
    };
    void update();
    return () => { disposed = true; if (previewSession) releaseCapture(previewSession); };
  }, [phase, cameraReady, serviceReady, stream]);
  useEffect(() => {
    const cleanup = () => {
      generation.current++; active.current = false; recording.current?.cancel(); recording.current = null;
      if (session.current) releaseCapture(session.current);
      session.current = '';
    };
    window.addEventListener('pagehide', cleanup);
    return () => { window.removeEventListener('pagehide', cleanup); cleanup(); };
  }, []);

  const start = async () => {
    if (busy || phase === 'recording' || !stream || !cameraReady || !serviceReady) return;
    const run = ++generation.current;
    const current = () => generation.current === run;
    active.current = true; stopRequested.current = false;
    setPhase('starting'); setError(''); setStatus(null); setProgress(0); setProcessingLabel('Finishing your recording…'); onOverlay([]);
    if (session.current) releaseCapture(session.current);
    session.current = '';
    try {
      const created = await bimRequest<{ id: string }>('sessions', { mode: 'sequence', deferred: true });
      if (!current()) { releaseCapture(created.id); return; }
      session.current = created.id;
      const captured = new BrowserWordRecording(stream);
      recording.current = captured;
      setPhase('recording');
      const canvas = document.createElement('canvas');
      let response: CaptureResponse | null = null;
      while (active.current && current()) {
        const began = performance.now();
        const source = video.current;
        if (!source?.videoWidth || !source.videoHeight) throw new Error('Camera is not ready. Please retry.');
        // Pause checks use a small image; recording continues at the native
        // camera frame rate while this request runs, with no upload queue.
        const width = Math.min(640, source.videoWidth);
        const height = Math.round(source.videoHeight * width / source.videoWidth);
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        const timestamp = captured.elapsed();
        canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Camera frame unavailable.')), 'image/jpeg', .8));
        if (!current()) return;
        response = await bimRequest<CaptureResponse>(`sessions/${created.id}/frame?time=${timestamp}`, blob);
        if (!current()) return;
        setStatus(response); onOverlay(response.overlay ?? []); setPositioned(response.positioned === true);
        if (!response.done && (stopRequested.current || captured.elapsed() >= 60)) response = await bimRequest<CaptureResponse>(`sessions/${created.id}/stop`);
        if (response.done) break;
        // Sample the latest frame, with one request in flight and no backlog.
        await new Promise(resolve => window.setTimeout(resolve, Math.max(0, 1000 / 60 - (performance.now() - began))));
      }
      setPhase('processing'); setProcessingLabel('Finishing your recording…');
      const movie = await captured.finish();
      recording.current = null;
      if (!current()) return;
      setStatus(response);
      const ranges = response?.capture_ranges;
      if (!response?.needs_samples || !ranges?.length || response.incomplete) throw new Error('No complete recording captured. Keep your hands visible and try again.');
      setPhase('processing'); onOverlay([]);
      // Each clip has 64 acknowledged sample uploads and one recognition result;
      // the last unit is the completed local sentence-composition request.
      const totalWork = ranges.length * 65 + 1;
      let recognized: CaptureResponse | null = null;
      for (let clip = 0; clip < ranges.length; clip++) {
        setProcessingLabel(`Preparing sign ${clip + 1} of ${ranges.length}…`);
        await uploadRecordedWord(movie, ranges[clip],
          frame => bimRequest(`sessions/${created.id}/sample?clip=${clip}`, frame), current,
          count => { if (current()) setProgress((clip * 65 + count) / totalWork); });
        if (!current()) return;
        setProcessingLabel(`Recognizing sign ${clip + 1} of ${ranges.length}…`);
        recognized = await bimRequest<CaptureResponse>(`sessions/${created.id}/recognize?clip=${clip}`);
        if (!current()) return;
        setProgress(((clip + 1) * 65) / totalWork);
      }
      // Compose only once every clip has been recognized. The session endpoint
      // uses the same sentence formula as webcam_test, including all word groups.
      setProcessingLabel('Building your sentence…');
      const sentence = await bimRequest<BimSentence>(`sessions/${created.id}/compose`);
      if (!current()) return;
      setProgress(1);
      const results = recognized?.outcomes?.flatMap(outcome => outcome.result ? [outcome.result] : []) ?? [];
      const confidence = results.length ? Math.min(...results.map(result => result.top_three[0].confidence)) : 0;
      const uncertain = results.some(result => result.low_confidence);
      if (sentence.status === 'candidate') {
        onCandidate({ text: `${sentence.en} / ${sentence.ms}`, confidence, source: 'model', status: 'candidate', uncertain,
          wordReview: { sentence, words: results.map(result => result.top_three[0]) } });
      } else {
        onCandidate({ text: '', confidence, source: 'model', status: 'low', uncertain: true,
          recognitionReview: { sentence, clips: (recognized?.outcomes ?? []).map(outcome => ({
            alternatives: [...new Map([...(outcome.result?.all_top_three ?? []), ...(outcome.result?.top_three ?? [])].map(word => [word.label, word])).values()], error: outcome.error,
          })) } });
      }
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : 'Capture failed. Please retry.');
    } finally {
      recording.current?.cancel(); recording.current = null;
      if (current()) { active.current = false; setPhase('idle'); if (session.current) releaseCapture(session.current); session.current = ''; }
    }
  };

  return <div className="bim-translator">
    <p className="bim-notice">Sign recognition and sentence conversion use the local Python API. No ILMU API key is needed for BIM to text.</p>
    <video ref={video} autoPlay playsInline muted className="capture-source" aria-hidden="true" onLoadedData={() => setCameraReady(true)} onEmptied={() => setCameraReady(false)} />
    <CameraStage stream={stream} recording={phase === 'recording'} cameraError={cameraError} overlay={overlay} positioningGuide positioned={positioned}>
      {phase === 'recording' && <div className="bim-camera-timer" aria-label="Recording timers">
        <strong>● RECORDING</strong>
        <span>Pause: {(status?.inactivity ?? 0).toFixed(1)}s</span>
        <span>Next word 1s · Stop 2s</span>
        <span>{status?.clips ?? 0} words · {cameraReady ? fps || Math.round(stream?.getVideoTracks()[0]?.getSettings().frameRate ?? 0) : 0} fps</span>
      </div>}
      {busy && <div className="bim-processing-overlay"><LoadingIndicator label={phase === 'starting' ? 'Starting recording…' : `${processingLabel} ${Math.round(progress * 100)}%`} progress={phase === 'processing' ? progress : undefined}/></div>}
    </CameraStage>
    <div className="bim-capture-actions">
      <span className="bim-camera-status" role="status" aria-live="polite">{busy ? phase === 'starting' ? 'Preparing your recording…' : 'Preparing your translation for review…' : phase === 'recording' ? status?.warning || 'Pause 1 second between words; 2 seconds to finish.' : !serviceChecked ? 'Connecting to recognition…' : !serviceReady ? 'Recognition is unavailable. Please try again shortly.' : !cameraReady ? 'Waiting for camera access…' : 'Ready to record your signs.'}</span>
      <button className="big-dark-button" disabled={busy || !cameraReady || !serviceReady} onClick={() => phase === 'recording' ? (stopRequested.current = true, setPhase('processing')) : void start()}>{phase === 'recording' ? <Square size={17}/> : <Camera size={18}/>} {phase === 'recording' ? 'Stop & review' : busy ? 'Please wait…' : 'Start recording'}</button>
      {error && <span role="alert" className="bim-capture-error">{error}</span>}
    </div>
  </div>;
}
