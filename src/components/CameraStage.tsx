import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LandmarkOverlay } from '../services/bimRecognition';
import { Hand } from 'lucide-react';
import { PositioningGuide } from './PositioningGuide';
import { LandmarkSmoother } from '../services/landmarkSmoothing';

export function CameraStage({ stream, recording, cameraError, overlay = [], positioningGuide = false, positioned = false, children }: { children?: ReactNode; overlay?: LandmarkOverlay; positioningGuide?: boolean; positioned?: boolean; stream: MediaStream | null; recording: boolean; cameraError: string }) {
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const targetOverlay = useRef({ groups: overlay, received: performance.now() });
  const [aspect, setAspect] = useState(16 / 9);
  const updateAspect = () => {
    const video = videoRef.current;
    if (video?.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight);
  };
  useEffect(() => { if (videoRef.current) videoRef.current.srcObject = stream; }, [stream]);
  useEffect(() => { targetOverlay.current = { groups: overlay, received: performance.now() }; }, [overlay]);
  useEffect(() => {
    const canvas = overlayRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !stream) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const smoother = new LandmarkSmoother();
    let animation = 0;
    const draw = (now: number) => {
      const width = Math.min(960, video.videoWidth || 960);
      const height = Math.round(width / (video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const latest = targetOverlay.current;
      const groups = smoother.update(now - latest.received > 300 ? [] : latest.groups, now);
      for (const group of groups) {
        ctx.strokeStyle = group.color; ctx.fillStyle = group.color; ctx.lineWidth = canvas.width / 480;
        ctx.beginPath();
        for (const [a, b] of group.edges) {
          const p = group.points[a], q = group.points[b];
          ctx.moveTo(p[0] * canvas.width, p[1] * canvas.height);
          ctx.lineTo(q[0] * canvas.width, q[1] * canvas.height);
        }
        ctx.stroke(); ctx.beginPath();
        for (const index of new Set(group.edges.flat())) {
          const p = group.points[index];
          const x = p[0] * canvas.width, y = p[1] * canvas.height, radius = canvas.width / 384;
          ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      animation = requestAnimationFrame(draw);
    };
    animation = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animation);
  }, [stream]);
  return <div className={`camera-stage ${stream ? 'camera-live' : ''}`} style={{ aspectRatio: aspect }}>
    {stream ? <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={updateAspect} onResize={updateAspect} aria-label="Live camera preview" /> : <div className="camera-illustration" aria-hidden="true"><div className="camera-orbit orbit-one"/><div className="camera-orbit orbit-two"/><Hand size={86} strokeWidth={0.9} /></div>}
    {stream && <canvas ref={overlayRef} className="camera-landmarks" aria-hidden="true"/>}
    {stream && positioningGuide && <PositioningGuide ready={positioned}/>}
    {recording && !children && <div className="recording-badge"><span/> Recording</div>}
    {!stream && <div className="camera-overlay"><strong>{cameraError ? 'Camera unavailable' : 'Your signs appear here'}</strong>{cameraError && <span role="alert">{cameraError}</span>}</div>}
    {children}
  </div>;
}
