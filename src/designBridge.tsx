import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { Mic, Play } from 'lucide-react';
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
import './components/exampleScenario.css';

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

function LivePatient({ onConfirmed, showRecognizedSigns = false }: { onConfirmed: (text: string) => void; showRecognizedSigns?: boolean }) {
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
      onCancel={() => setCandidate(null)} onSentence={sentence => setCandidate({ ...candidate, text: `${sentence.en} / ${sentence.ms}`, wordReview: { ...candidate.wordReview!, sentence } })}/> : <p>{candidate.text}</p>}>
    {showRecognizedSigns && !!candidate.wordReview?.words.length && <p aria-label="Recognised signs">
      Recognised signs: {candidate.wordReview.words.map(word => word.ms || word.en || word.label).join(' → ')}
    </p>}
  </TranslationConfirmation>;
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

const exampleTurns = [
  { sign: 'DEMAM', video: '1FNknnpg0d4Y8YA_1AmeuS3lau1NKL5U2', doctor: 'Where do you hurt?' },
  { sign: 'SAKIT-KEPALA', video: '1isycZFo1GhNdLDn88W5LeVq9NoHGIjcL', doctor: 'Are you tired?' },
  { sign: 'PENAT', video: '1UrnBvbF7O7Ojn7R-UEh1VIM0plS90qV7', doctor: 'Please sit down and wait.' },
];

function ExampleScenario({ onExit }: { onExit: () => void }) {
  const [turn, setTurn] = useState(0);
  const [step, setStep] = useState<'tutorial' | 'camera' | 'doctor'>('tutorial');
  const [patientText, setPatientText] = useState('');
  const [tryingMessage, setTryingMessage] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = exampleTurns[turn];

  useEffect(() => {
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: 'nearest' });
  }, [turn, step, tryingMessage]);

  const advance = () => {
    setPatientText('');
    setStep('tutorial');
    setTurn(value => value + 1);
  };

  return <div className="bim-workbench example-scenario">
    <div className="bim-heading example-scenario-header">
      <h2 ref={heading} tabIndex={-1}>Example scenario</h2>
      <button type="button" onClick={onExit}>Exit scenario</button>
    </div>
    {tryingMessage ? <>
      <TextToBim voiceFirst showProposedSigns/>
      <button type="button" onClick={() => setTryingMessage(false)}>Back to scenario summary</button>
    </> : !current ? <>
      <h3>Scenario complete</h3>
      <p>Speak a new message and review the BIM translation.</p>
      <div className="row">
        <button type="button" className="bim-primary" onClick={() => setTryingMessage(true)}>Try your own message</button>
        <button type="button" onClick={() => setTurn(0)}>Restart scenario</button>
      </div>
    </> : <>
      <div className="example-context"><strong>Fever, headache and fatigue</strong><span>{step === 'doctor' ? 'Doctor' : 'Patient'} · Turn {turn + 1} of {exampleTurns.length}</span></div>
      {step === 'tutorial' && <section className="example-tutorial" aria-labelledby="example-tutorial-heading">
        <h3 id="example-tutorial-heading">How to sign {current.sign}</h3>
        <iframe title={`Real-person BIM tutorial for ${current.sign}`} src={`https://drive.google.com/file/d/${current.video}/preview`} allow="fullscreen" allowFullScreen/>
        <div className="row">
          <button type="button" className="bim-primary" onClick={() => setStep('camera')}>Try this sign on camera</button>
          <a href={`https://drive.google.com/file/d/${current.video}/view`} target="_blank" rel="noreferrer">Open tutorial video</a>
        </div>
      </section>}
      {step === 'camera' && <>
        <section className="example-callout example-sign-prompt" aria-label="Sign to practise">
          <div><span className="example-prompt-label">Sign on camera</span><h3>{current.sign}</h3></div>
          <button type="button" onClick={() => setStep('tutorial')}><Play size={18} aria-hidden="true"/> Replay tutorial</button>
        </section>
        <LivePatient showRecognizedSigns onConfirmed={text => { setPatientText(text); setStep('doctor'); }}/>
      </>}
      {step === 'doctor' && <>
        <div className="bim-notice">Patient’s confirmed translation: <strong>{patientText}</strong></div>
        <section className="example-callout example-voice-prompt" aria-label="Suggested doctor response">
          <Mic size={24} aria-hidden="true"/>
          <div><span className="example-prompt-label">Say this to the patient</span><h3>“{current.doctor}”</h3></div>
        </section>
        <TextToBim key={turn} voiceFirst showProposedSigns onPatientResponse={advance}
          patientResponseLabel={turn === exampleTurns.length - 1 ? 'Finish example' : 'Next patient turn'}/>
      </>}
    </>}
  </div>;
}

export function mountExampleScenario(element: HTMLElement, onExit: () => void) {
  const root = createRoot(element);
  root.render(<ExampleScenario onExit={onExit}/>);
  return () => root.unmount();
}
