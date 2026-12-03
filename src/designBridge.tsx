import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import type { Avatar } from '../engine/text-to-bim/playback.mjs';
import { AvatarPlayer } from './components/AvatarPlayer';
import { BimTranslator } from './components/BimTranslator';
import { PhraseGroupEditor } from './components/PhraseGroupEditor';
import { TextToBim } from './components/TextToBim';
import { TranslationConfirmation } from './components/TranslationConfirmation';
import { RecognitionReview } from './components/RecognitionReview';
import { openSignCamera, stopMediaStream } from './services/camera';
import type { PatientCandidate } from './mock';
import './components/translation.css';
import './components/liveCapture.css';

// This fixed opening uses supplied clips independently of translation vocabulary.
const guidedClips: Avatar[] = [
  { gloss: 'INI', file: 'connector2/Additional-BIM-ini.mp4', en: 'This', validation: 'unvalidated' },
  { gloss: 'JURUBAHASA-ISYARAT', file: 'connector2/Additional-BIM-jurubahasa-isyarat.mp4', en: 'Sign language interpreter', validation: 'unvalidated' },
  { gloss: 'SOALAN', file: 'connector2/Additional-BIM-soalan.mp4', en: 'Question', validation: 'unvalidated' },
  { gloss: 'HELLO-AWAK-SAKIT-APA', file: 'Hello-Awak-Sakit-Apa-Relaxed-Idle.mp4', en: 'Hello, what hurts?', validation: 'unvalidated' },
];

export function mountGuidedOpening(element: HTMLElement, onContinue: () => void) {
  const root = createRoot(element);
  root.render(<div className="bim-workbench">
    <h2>Guided conversation</h2>
    <p className="bim-live-message" lang="ms">Ini jurubahasa isyarat. Soalan, awak sakit apa?</p>
    <AvatarPlayer clips={guidedClips} autoPlay/>
    <button type="button" className="btn btn-primary" onClick={onContinue}>Continue</button>
  </div>);
  return () => root.unmount();
}

function LivePatient({ onConfirmed }: { onConfirmed: (text: string) => void }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [candidate, setCandidate] = useState<PatientCandidate | null>(null);
  useEffect(() => {
    if (candidate) return;
    let disposed = false;
    let current: MediaStream | null = null;
    setError('');
    void openSignCamera().then(media => {
      if (disposed) { stopMediaStream(media); return; }
      current = media; setStream(media);
    }).catch(cause => { if (!disposed) setError(cause instanceof Error ? cause.message : 'Camera unavailable.'); });
    return () => { disposed = true; stopMediaStream(current); setStream(null); };
  }, [candidate, attempt]);
  if (candidate?.recognitionReview) return <RecognitionReview review={candidate.recognitionReview} onCandidate={setCandidate} onRetry={() => setCandidate(null)}/>;
  if (candidate?.phraseReview) return <div className="bim-workbench"><h2>Let’s check your signs</h2>
    <PhraseGroupEditor words={candidate.phraseReview.words} sentence={candidate.phraseReview.sentence}
      onCancel={() => setCandidate(null)} onSentence={sentence => setCandidate({ ...candidate, text: `${sentence.en} / ${sentence.ms}`, wordReview: { ...candidate.phraseReview!, sentence }, phraseReview: undefined })}/>
  </div>;
  if (candidate) return <TranslationConfirmation message={candidate.text.split(' / ')[0]}
    subtitle="Share your intended pain or need with the doctor." confidence={candidate.confidence} uncertain={candidate.uncertain}
    retryLabel="Record again" onRetry={() => setCandidate(null)} disabled={candidate.status !== 'candidate'} onConfirm={() => onConfirmed(candidate.text)}
    detailsLabel={candidate.wordReview ? 'See the word-group editor variant' : 'See translation details'}
    details={candidate.wordReview ? <PhraseGroupEditor words={candidate.wordReview.words} sentence={candidate.wordReview.sentence}
      onCancel={() => setCandidate(null)} onSentence={sentence => setCandidate({ ...candidate, text: `${sentence.en} / ${sentence.ms}`, wordReview: { ...candidate.wordReview!, sentence } })}/> : <p>{candidate.text}</p>}/>;
  return <div className="bim-workbench bim-patient-workspace"><h2>BIM to text</h2><p>Record one sign at a time. Pause one second between signs and two seconds to finish. Check the result before sharing it.</p>
    <BimTranslator stream={stream} cameraError={error} onCandidate={setCandidate}/>
    {error && <button onClick={() => setAttempt(value => value + 1)}>Retry camera</button>}
  </div>;
}

export function mountLivePage(element: HTMLElement, mode: 'patient' | 'text', initialText: string, onConfirmed: (text: string) => void, onDraftChange?: (text: string) => void, options: { voice?: boolean; library?: boolean; onPatientResponse?: () => void } = {}) {
  const root = createRoot(element);
  root.render(mode === 'patient' ? <LivePatient onConfirmed={onConfirmed}/> : <TextToBim initialText={initialText} initialTab={options.library ? 'library' : 'translate'} voiceFirst={options.voice} onPatientResponse={options.onPatientResponse} onConfirmed={onConfirmed} onDraftChange={onDraftChange}/>);
  return () => root.unmount();
}
