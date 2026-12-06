import { useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, ArrowRight } from 'lucide-react';
import { assets, type Avatar, type PlaybackPlan } from '../../engine/text-to-bim/playback.mjs';
import { translateMessage } from '../services/ilmu';
import { SpeechInput, type SpeechPackInstaller } from '../services/speech';
import { AvatarPlayer } from './AvatarPlayer';
import { SpeechPackSetup } from './SpeechPackSetup';
import { TranslationConfirmation } from './TranslationConfirmation';
import './translation.css';

export function TextToBim({ initialText = '', initialTab = 'translate', voiceFirst = true, onPatientResponse, onDraftChange, onConfirmed, showProposedSigns = false, patientResponseLabel = 'Start patient response' }: { initialText?: string; initialTab?: 'translate' | 'library'; voiceFirst?: boolean; onPatientResponse?: () => void; onDraftChange?: (text: string) => void; onConfirmed?: (text: string) => void; showProposedSigns?: boolean; patientResponseLabel?: string }) {
  const [text, setText] = useState(initialText);
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState<PlaybackPlan | null>(null);
  const [clips, setClips] = useState<Avatar[]>([]);
  const [step, setStep] = useState<'input' | 'confirm' | 'playback'>('input');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [installSpeechPack, setInstallSpeechPack] = useState<SpeechPackInstaller>();
  const [listening, setListening] = useState(false);
  const [language, setLanguage] = useState('en-SG');
  const [voiceInput, setVoiceInput] = useState(voiceFirst);
  const speech = useRef(new SpeechInput());
  const run = useRef(0);
  const preview = useRef<HTMLElement>(null);
  const voiceOrb = useRef<HTMLButtonElement>(null);
  const voiceEnergy = useRef(0);
  useEffect(() => {
    if (!listening) {
      voiceEnergy.current = 0;
      voiceOrb.current?.style.setProperty('--voice-energy', '0');
    }
  }, [listening]);
  useEffect(() => {
    if (clips.length) preview.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [clips]);
  useEffect(() => {
    return () => { run.current++; speech.current.stop(false); };
  }, []);
  const edit = (value: string) => {
    run.current++; setText(value); setPlan(null); setClips([]); setStep('input'); setError(''); setBusy(false);
    onDraftChange?.(value);
  };
  const translate = async (message = text) => {
    if (!message.trim()) { setError('Speak or type a message before continuing.'); return; }
    const current = ++run.current;
    speech.current.stop(false); setListening(false); setBusy(true); setError(''); setClips([]);
    try {
      const result = await translateMessage(message.trim(), true);
      if (current === run.current) { setPlan(result); setStep('confirm'); }
    } catch (cause) { if (current === run.current) { setPlan(null); setError(cause instanceof Error ? cause.message : 'Translation unavailable.'); } }
    finally { if (current === run.current) setBusy(false); }
  };
  const record = async () => {
    if (listening) { speech.current.endRecording(); return; }
    setError(''); setInstallSpeechPack(undefined); setListening(true);
    void speech.current.start({ mode: 'success', forceMock: false, turn: 0, language,
      onText: value => edit(value), onLevel: level => {
        const target = Math.max(0, Math.min(1, level));
        voiceEnergy.current += (target - voiceEnergy.current) * (target > voiceEnergy.current ? 0.3 : 0.12);
        voiceOrb.current?.style.setProperty('--voice-energy', voiceEnergy.current.toFixed(3));
      },
      onFinish: result => {
        setListening(false);
        if (!result.transcript) {
          setError('No speech was detected. Try again or use text input.');
          return;
        }
        edit(result.transcript);
        void translate(result.transcript);
      },
      onError: (message, install) => { setError(message); setInstallSpeechPack(() => install); setListening(false); },
    });
  };
  const visibleAssets = assets.filter(asset => `${asset.en} ${asset.gloss}`.toLowerCase().includes(search.toLowerCase()));
  const hasIlmuSuggestion = !!plan?.matchSource.startsWith('ilmu')
    && plan.interpretation !== plan.source && !plan.originalWordingUsed;
  if (step === 'playback' && plan) return <div className="bim-workbench">
    <h2>BIM video playback</h2><p className="bim-live-message">{plan.interpretation}</p>
    <p className="bim-notice">Unvalidated avatar preview · Check the signs and meaning with a BIM reviewer.</p>
    <AvatarPlayer key={plan.clips.map(clip => clip.file).join('|')} clips={plan.clips} autoPlay/>
    <div className="bim-live-controls"><button onClick={() => setStep('confirm')}>Back to confirmation</button><button onClick={() => edit('')}>New message</button>{onPatientResponse && <button onClick={onPatientResponse}>{patientResponseLabel}</button>}</div>
  </div>;
  if (step === 'confirm' && plan) return <TranslationConfirmation
    message={plan.interpretation} messageLabel={hasIlmuSuggestion ? 'ILMU Suggested' : undefined}
    subtitle={hasIlmuSuggestion
      ? 'Compare the suggested wording with your original message.'
      : 'Check the message before sharing it with your patient.'}
    retryLabel="No, edit message" onRetry={() => { edit(text); setVoiceInput(false); }} disabled={!plan.prototypePreviewAvailable}
    detailsLabel="See BIM signs and translation details"
    onConfirm={() => { setStep('playback'); onConfirmed?.(plan.interpretation); }}
    details={<>{!hasIlmuSuggestion && <p>Original message: {text}</p>}
      {plan.originalWordingUsed && <p>Your original wording is retained. ILMU’s expanded caption was discarded; the sign sequence matches the literal list you entered.</p>}
      {!hasIlmuSuggestion && <span className="bim-eyebrow">{plan.matchSource.startsWith('ilmu') ? 'ILMU ANALYSIS' : 'LOCAL MATCH'}</span>}
      {!showProposedSigns && <div className="bim-gloss">{plan.gloss.map((gloss, i) => <span key={`${i}-${gloss}`}>{gloss}</span>)}</div>}
      <p>Unvalidated avatar preview · Confirm that all details of your message are preserved.</p></>}>
    <div className="confirmation-blockers">
      {showProposedSigns && !!plan.gloss.length && <section aria-label="Proposed BIM signs"><p>Proposed BIM signs</p><div className="bim-gloss">{plan.gloss.map((gloss, i) => <span key={`${i}-${gloss}`}>{gloss}</span>)}</div></section>}
      {hasIlmuSuggestion && <p><strong>Original message:</strong> {text}</p>}
      <p role="status">Translation status: {plan.translationStatus.replaceAll('_', ' ')}</p>
      {plan.reviewReasons.map(reason => <p key={reason}>{reason}</p>)}
      {plan.timeApproximation && <p role="status">{plan.timeApproximation}</p>}
      {!plan.gloss.length && !plan.missingConcepts?.length && <p role="status">{plan.status === 'ambiguous' ? 'The meaning is ambiguous. Clarify the words or split the message.' : 'No complete supported meaning was found. Edit your message to try again.'}</p>}
      {!!plan.missingAssets.length && <p role="status">Missing clips: {plan.missingAssets.join(', ')}. No partial sentence will play.</p>}
      {!!plan.missingMarkers.length && <p role="status">Required facial/head cues are unavailable: {plan.missingMarkers.map(marker => marker.cue).join(', ')}. Sentence preview is blocked.</p>}
      {!!plan.missingConcepts?.length && <p role="status">Meaning that cannot be fully conveyed: {plan.missingConcepts.join('; ')}</p>}
      {plan.languageStatus && <p role="status">ILMU {plan.languageStatus.replaceAll('_', ' ')}.</p>}
    </div>
  </TranslationConfirmation>;
  return <div className="bim-workbench">
    <div className="bim-heading"><div><span className="bim-eyebrow">ENGLISH / BAHASA MELAYU → BIM</span><h2>{initialTab === 'library' ? 'Avatar library' : 'Text to BIM'}</h2></div></div>
    {initialTab !== 'library' ? <>
      {voiceInput ? <div className="voice-wrap">
        <label className="voice-language">Speech language <select aria-label="Speech language" value={language} onChange={event => { setLanguage(event.target.value); setError(''); setInstallSpeechPack(undefined); }} disabled={listening || busy}><option value="en-SG">English</option><option value="ms-MY">Bahasa Melayu</option></select></label>
        <p className="voice-draft" aria-live="polite">{text || 'What would you like to say?'}</p>
        <button ref={voiceOrb} className={`voice-orb ${listening ? 'listening' : ''}`} disabled={busy} onClick={() => void record()} aria-pressed={listening} aria-label={listening ? 'Stop speaking' : 'Start speaking'}>
          <span className="speaking-globe"><video src={new URL('../../frontend-design-ILMU/speaking-globe.mp4', import.meta.url).href} autoPlay muted loop playsInline/></span>
        </button>
        <p className="voice-status" role="status">{busy ? 'PREPARING CONFIRMATION…' : listening ? 'LISTENING' : 'TAP TO SPEAK'}</p>
        <p>Pause for two seconds or tap again to review your message.</p>
        <button className="input-mode-toggle" aria-label="Switch to text input" title="Switch to text input" onClick={() => { speech.current.stop(false); setListening(false); run.current++; setBusy(false); setVoiceInput(false); }}><Keyboard size={22}/></button>
      </div> : <form className="bim-text-composer" onSubmit={event => { event.preventDefault(); void translate(); }}>
        <label className="bim-field">What would you like to say?<textarea autoFocus aria-label="Message to translate into BIM" maxLength={2000} rows={5} value={text} onChange={event => edit(event.target.value)} placeholder="Type your message to the patient…"/></label>
        <div className="bim-input-actions">
          <button type="button" className="input-mode-toggle" aria-label="Switch to voice input" title="Switch to voice input" onClick={() => { run.current++; setBusy(false); setVoiceInput(true); }}><Mic size={22}/></button>
          <button type="submit" className="bim-primary" disabled={busy || !text.trim()}>{busy ? 'Preparing confirmation…' : 'Review message'} <ArrowRight size={18}/></button>
        </div>
      </form>}
    </> : <>
      <label className="bim-field">Search all avatar clips<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search English, Malay or a number…"/></label>
      <p>{visibleAssets.length} of {assets.length} clips · Individual clip previews do not form a translated sentence.</p>
      <div className="bim-asset-grid">{visibleAssets.map(asset => <button key={asset.file} onClick={() => setClips([asset])}><strong>{asset.gloss}</strong><span>{asset.en}</span><small>Preview clip →</small></button>)}</div>
    </>}
    {error && <p className="bim-error" role="alert">{error}</p>}
    {voiceInput && installSpeechPack && <SpeechPackSetup install={installSpeechPack}/>}
    {!!clips.length && <section ref={preview} className="bim-preview"><div className="bim-heading"><h3>Avatar preview</h3><button onClick={() => setClips([])}>Close preview</button></div><AvatarPlayer key={clips.map(clip => clip.file).join('|')} clips={clips}/></section>}
  </div>;
}
