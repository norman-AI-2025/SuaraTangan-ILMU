import { useState } from 'react';
import type { SpeechPackInstaller } from '../services/speech';

export function SpeechPackSetup({ install }: { install: SpeechPackInstaller }) {
  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready' | 'failed'>('idle');

  const download = async () => {
    setStatus('downloading');
    try {
      setStatus(await install() ? 'ready' : 'failed');
    } catch {
      setStatus('failed');
    }
  };

  return <div>
    {status !== 'ready' && <button type="button" className="secondary-wide" disabled={status === 'downloading'} onClick={() => void download()}>
      {status === 'downloading' ? 'Downloading speech pack…' : 'Download on-device speech pack'}
    </button>}
    <div role="status">
      {status === 'ready' && 'On-device speech is ready. Tap the mic to speak.'}
      {status === 'failed' && 'Could not download the speech pack. Check your connection and try again, or switch to text input.'}
    </div>
  </div>;
}
