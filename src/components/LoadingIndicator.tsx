import { useEffect, useRef, useState } from 'react';
import './loadingIndicator.css';

/** Shared reflective-orb animation with a baked white background. */
export function LoadingIndicator({ label = 'Loading…', progress, compact = false }: { label?: string; progress?: number; compact?: boolean }) {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (reducedMotion) videoRef.current?.pause();
    else void videoRef.current?.play().catch(() => {});
  }, [reducedMotion]);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const value = progress === undefined ? undefined : Math.max(0, Math.min(1, progress));
  return <div className={`glass-loader ${compact ? 'glass-loader-compact' : ''}`} role="status" aria-live="polite">
    <div className="glass-loader-symbol" aria-hidden="true"><video ref={videoRef} className="glass-loader-video" src="/assets/loading-orb-white.mp4" poster="/assets/loading-orb-white-poster.jpg" autoPlay={!reducedMotion} loop={!reducedMotion} muted playsInline onLoadedData={event => { if (!reducedMotion) void event.currentTarget.play().catch(() => {}); }} onPause={event => { if (!reducedMotion && !document.hidden && event.currentTarget.isConnected) void event.currentTarget.play().catch(() => {}); }}/></div>
    <div className="glass-loader-copy"><span>{label}</span><div className={`glass-loading-track ${value === undefined ? 'glass-loading-indeterminate' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === undefined ? undefined : Math.round(value * 100)}><i style={value === undefined ? undefined : { width: `${value * 100}%` }}/></div></div>
  </div>;
}
