import { useEffect, useRef, useState } from 'react';
import type { Avatar } from '../../engine/text-to-bim/playback.mjs';

const videoUrls = import.meta.glob('/3D_avatar/v2/**/*.mp4', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export function AvatarPlayer({ clips, onComplete, autoPlay = false }: { clips: Avatar[]; onComplete?: () => void; autoPlay?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const [speed, setSpeed] = useState(1.25);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const clip = clips[index];
  const source = clip && videoUrls[`/3D_avatar/v2/${clip.file}`];
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.defaultPlaybackRate = speed;
    element.playbackRate = speed;
    if (playing) void element.play().catch(() => {
      setPlaying(false);
      setError(current => current || 'Playback paused. Press Play to continue.');
    });
    else element.pause();
  }, [playing, index, speed]);
  const move = (next: number) => { setIndex(next); setProgress(0); setError(''); };
  return <div className="avatar-player" ref={container}>
    <div className="avatar-video-wrap">
      <video ref={video} src={source} playsInline muted preload="auto" aria-label={`BIM avatar: ${clip?.en ?? ''}`}
        onError={() => { setPlaying(false); setError(`Could not load ${clip?.en}. Playback stopped; no sign was skipped.`); }}
        onTimeUpdate={event => { const el = event.currentTarget; setProgress(el.duration ? el.currentTime / el.duration : 0); }}
        onEnded={() => {
          if (index + 1 < clips.length) move(index + 1);
          else { setPlaying(false); setProgress(1); onComplete?.(); }
        }}/>
      <span className="avatar-caption">{clip?.gloss} · {index + 1} / {clips.length}</span>
    </div>
    <progress aria-label="Avatar sequence progress" max={clips.length} value={index + progress}/>
    <div className="avatar-controls">
      <button type="button" disabled={!index} onClick={() => move(index - 1)}>Previous</button>
      <button type="button" disabled={!source} className="bim-primary" onClick={() => {
        setError('');
        if (index === clips.length - 1 && progress === 1) { move(0); if (video.current) video.current.currentTime = 0; }
        setPlaying(value => !value);
      }}>{playing ? 'Pause' : progress === 1 && index === clips.length - 1 ? 'Replay' : 'Play'}</button>
      <button type="button" disabled={index >= clips.length - 1} onClick={() => move(index + 1)}>Next</button>
      <label>Speed <select value={speed} onChange={event => setSpeed(Number(event.target.value))}>
        <option value={0.5}>0.5×</option><option value={0.75}>0.75×</option><option value={1}>1×</option><option value={1.25}>1.25×</option>
      </select></label>
      <button type="button" onClick={() => void container.current?.requestFullscreen?.().catch(() => setError('Fullscreen is unavailable in this browser.'))}>Fullscreen</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
