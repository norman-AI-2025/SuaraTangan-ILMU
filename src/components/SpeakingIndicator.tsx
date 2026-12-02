import { memo, useEffect, useRef, useState, type RefObject } from 'react';

/** Decode at a steady speed; animate audio response outside React's render loop. */
export const SpeakingIndicator = memo(function SpeakingIndicator({ listening, levelRef }: { listening: boolean; levelRef: RefObject<number> }) {
  const video = useRef<HTMLVideoElement>(null);
  const globe = useRef<HTMLSpanElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    // Slowing a 30fps clip to .65× made idle playback ~20fps; continuously
    // changing playbackRate also made the decoder chase microphone noise.
    element.playbackRate = 1;
    const play = () => { if (!document.hidden && element.paused) void element.play().catch(() => {}); };
    play();
    document.addEventListener('visibilitychange', play);
    return () => document.removeEventListener('visibilitychange', play);
  }, []);
  useEffect(() => {
    if (!listening) { globe.current?.style.setProperty('transform', 'translateZ(0) scale(1)'); return; }
    let frame = 0;
    let previous = performance.now();
    let energy = 0;
    const animate = (now: number) => {
      const dt = Math.min(64, now - previous);
      previous = now;
      const target = Math.min(1, Math.max(0, levelRef.current ?? 0));
      // Fast attack, gentle release: smooth out noise without delaying speech.
      energy += (target - energy) * (1 - Math.exp(-dt / (target > energy ? 65 : 170)));
      globe.current?.style.setProperty('transform', `translateZ(0) scale(${1 + energy * .14})`);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [listening, levelRef]);
  return <span ref={globe} className="speaking-indicator" aria-hidden="true">
    {failed ? <span className="speaking-video-fallback">{listening ? '■' : '●'}</span> : <video ref={video} src="/assets/speaking-globe-smooth.mp4" autoPlay muted loop playsInline preload="auto" onError={() => setFailed(true)}/>}
  </span>;
});
