import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, ChevronDown, Hand, History, Keyboard, Maximize, Menu, MessageCircle, Mic, MoreHorizontal, Pause, Play, RotateCcw, Search, ShieldCheck, Sparkles, Type, Volume2, X } from 'lucide-react';
import { IconButton } from './components/Controls';
import { SpeakingIndicator } from './components/SpeakingIndicator';
import { initialQuestion, introduction, templates, type ConversationMessage, type SpeechMode, type Template } from './mock';
import { LoadingIndicator } from './components/LoadingIndicator';
import { WelcomeAnimation } from './components/WelcomeAnimation';
import { PhraseGroupEditor } from "./components/PhraseGroupEditor";
import { BimTranslator } from './components/BimTranslator';
import { openSignCamera, stopMediaStream } from './services/camera';
import { SpeechInput, requestMicrophoneAccess, speakText, stopSpeech } from './services/speech';
import { retrieveMockBimVideo } from './services/templateRetrieval';
import { conversationReducer, initialState, type Stage } from './state/conversation';

const stageName: Record<Stage, string> = { idle: 'Welcome', introduction: 'Introduction', direction: 'Choose direction', question: 'Medical question', patientCapture: 'BIM to text', patientProcessing: 'AI processing', patientConfirm: 'Patient confirmation', doctorPatient: 'Patient translation', doctorVoice: 'Doctor voice input', doctorListening: 'Listening', doctorText: 'Doctor text input', doctorConfirm: 'Doctor confirmation', bimPlayback: 'BIM playback', quick: 'Quick messages', history: 'Conversation history', ending: 'Conversation review' };
const demoCategories = ['General consultation', 'Medical history', 'Examination instructions', 'Communication assistance', 'Conversation completion'];

function App() {
  const [state, dispatch] = useReducer(conversationReducer, initialState);
  const [menuOpen, setMenuOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [speechMode, setSpeechMode] = useState<SpeechMode>('success');
  const [forceMockSpeech, setForceMockSpeech] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [missingBim, setMissingBim] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestId = useRef(0);
  const runId = useRef(0);
  const speech = useRef(new SpeechInput());
  const [cameraError, setCameraError] = useState('');
  const [voiceSource, setVoiceSource] = useState<'browser' | 'mock'>('mock');
  const voiceLevel = useRef(0);
  const [sourceLanguage, setSourceLanguage] = useState<'en-SG' | 'ms-MY'>('en-SG');
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [quickCategory, setQuickCategory] = useState(demoCategories[0]);
  const [quickSearch, setQuickSearch] = useState('');
  const [unsupportedMessage, setUnsupportedMessage] = useState('');
  const latestPatient = [...state.messages].reverse().find(item => item.sender === 'patient');
  const latestDoctor = [...state.messages].reverse().find(item => item.sender === 'doctor');
  const activeText = state.stage === 'introduction' ? introduction : state.stage === 'question' ? initialQuestion.text : state.activeTemplate?.text ?? '';
  const playbackAvailable = state.stage !== 'idle' && (state.stage === 'introduction' || state.activeTemplate?.id === initialQuestion.id || state.playbackStatus === 'mock') && !missingBim;
  const microphonePage = ['doctorVoice', 'doctorListening', 'doctorText'].includes(state.stage);
  const filteredQuick = useMemo(() => templates.filter(template => template.category === quickCategory && template.text.toLowerCase().includes(quickSearch.toLowerCase())), [quickCategory, quickSearch]);

  const stopCamera = () => { cameraRequestId.current++; stopMediaStream(streamRef.current); streamRef.current = null; setStream(null); };
  const stopAll = () => { runId.current++; stopCamera(); speech.current.stop(false); stopSpeech(); setPlaying(false); };
  useEffect(() => () => { stopMediaStream(streamRef.current); speech.current.stop(false); stopSpeech(); }, []);
  useEffect(() => {
    // Also cancel permission requests when leaving the voice screen before they resolve.
    if (!['doctorVoice', 'doctorListening'].includes(state.stage)) speech.current.stop(false);
  }, [state.stage]);
  useEffect(() => {
    if (!microphonePage || forceMockSpeech || speechMode === 'denied') return;
    let disposed = false;
    void requestMicrophoneAccess().catch(error => {
      if (!disposed) dispatch({ type: 'ERROR', message: error instanceof Error ? error.message : 'Microphone unavailable. Check browser permissions.' });
    });
    return () => { disposed = true; };
  }, [microphonePage, forceMockSpeech, speechMode]);
  useEffect(() => {
    if (state.stage !== 'patientCapture') return;
    const requestId = ++cameraRequestId.current;
    if (cameraDenied) { setCameraError('Camera permission denied in demo mode. Enable the camera or ask for assistance.'); return; }
    setCameraError('');
    void openSignCamera().then(media => {
      if (cameraRequestId.current !== requestId) { stopMediaStream(media); return; }
      streamRef.current = media; setStream(media);
    }).catch(error => { if (cameraRequestId.current === requestId) setCameraError(error instanceof Error ? error.message : 'Camera unavailable. Check camera permissions.'); });
    return () => { cameraRequestId.current++; stopMediaStream(streamRef.current); streamRef.current = null; setStream(null); };
  }, [state.stage, cameraDenied]);
  useEffect(() => { if (!playing) return; const timer = window.setInterval(() => setProgress(current => { const next = Math.min(100, current + 2.5 * speed); if (next >= 100) setPlaying(false); return next; }), 150); return () => window.clearInterval(timer); }, [playing, speed]);
  useEffect(() => {
    if (state.stage !== 'introduction' || !state.introPlaying) return;
    const timer = window.setTimeout(() => { setPlaying(false); dispatch({ type: 'INTRO_DONE' }); setProgress(0); }, 2100);
    return () => window.clearTimeout(timer);
  }, [state.stage, state.introPlaying]);

  const navigate = (stage: Stage) => { if (state.stage === 'idle') { if (stage !== 'patientCapture') return; dispatch({ type: 'START' }); } if (state.stage === 'doctorListening') speech.current.stop(false); if (state.stage === 'patientCapture') stopCamera(); dispatch({ type: 'NAVIGATE', stage }); setMenuOpen(false); setPlaying(false); };
  const startConversation = () => { stopAll(); dispatch({ type: 'START' }); setMenuOpen(false); setCameraError(''); setProgress(0); };
  const introStart = () => { dispatch({ type: 'INTRO_PLAY' }); setProgress(0); setPlaying(true); };
  const finishIntro = () => { setPlaying(false); dispatch({ type: 'INTRO_DONE' }); setProgress(0); };
  const goBack = () => { stopAll(); setMenuOpen(false); setUnsupportedMessage(''); dispatch({ type: 'BACK' }); };
  const beginPatientResponse = () => { setPlaying(false); setProgress(0); if (state.stage === 'question') dispatch({ type: 'QUESTION_DONE' }); else dispatch({ type: 'PLAYBACK_DONE' }); };

  const patientConfirm = () => { dispatch({ type: 'PATIENT_CONFIRM' }); stopCamera(); };
  const voiceStart = async (useMockOverride = false) => {
    if (state.stage !== 'doctorVoice') return;
    dispatch({ type: 'DRAFT', text: '' });
    const source = await speech.current.start({ mode: speechMode, forceMock: forceMockSpeech || useMockOverride, turn: state.doctorTurn, language: sourceLanguage, onText: text => dispatch({ type: 'DRAFT', text }), onLevel: level => { voiceLevel.current = level; }, onFinish: result => { dispatch({ type: 'DRAFT', text: result.transcript }); dispatch({ type: 'DOCTOR_REVIEW', method: 'voice' }); if (!result.transcript) dispatch({ type: 'ERROR', message: 'No speech was recognised. Redo voice or type your message before confirming.' }); }, onError: error => { dispatch({ type: 'VOICE_READY' }); dispatch({ type: 'ERROR', message: error }); } });
    if (source !== 'failed') { setVoiceSource(source); dispatch({ type: 'LISTENING' }); }
  };
  const stopListening = () => speech.current.finish(voiceSource);
  const doctorSend = () => { const result = retrieveMockBimVideo(state.draft, missingBim); if (!result.template || result.status === 'unavailable') { setUnsupportedMessage(state.draft); dispatch({ type: 'ERROR', message: 'No reviewed BIM video is available for this exact message. Choose an available quick message or seek human assistance.' }); return; } setUnsupportedMessage(''); dispatch({ type: 'DOCTOR_SEND', template: result.template, status: result.status, method: state.draftMethod }); setProgress(0); setPlaying(true); };
  const quickSelect = (template: Template) => { const result = retrieveMockBimVideo(template.text, missingBim); if (result.status === 'unavailable' || !result.template) { dispatch({ type: 'QUICK_UNAVAILABLE', text: template.text }); return; } dispatch({ type: 'DOCTOR_SEND', template, status: result.status, method: 'quick' }); setProgress(0); setPlaying(true); };
  const endRequest = () => { stopAll(); dispatch({ type: 'END_REQUEST' }); setMenuOpen(false); };
  const closeConversation = () => { stopAll(); dispatch({ type: 'END_CLOSE' }); setDemoOpen(false); setCameraError(''); setUnsupportedMessage(''); setProgress(0); };
  const resetDemo = () => { stopAll(); dispatch({ type: 'END_REQUEST' }); dispatch({ type: 'END_CLOSE' }); setSpeechMode('success'); setForceMockSpeech(false); setCameraDenied(false); setMissingBim(false); setDemoOpen(false); setMenuOpen(false); setCameraError(''); setProgress(0); };
  const patientFullscreen = () => { const target = document.querySelector('.main-card'); if (!document.fullscreenElement) void target?.requestFullscreen?.(); else void document.exitFullscreen?.(); };
  const replayBim = () => { setProgress(0); setPlaying(true); };
  const replayMessage = (item: ConversationMessage) => { if (item.sender === 'patient') speakText(item.text); else if (item.playback === 'mock') { const template = templates.find(value => value.id === item.templateId); if (template) { dispatch({ type: 'PLAY_HISTORY_TEMPLATE', template }); setProgress(0); setPlaying(true); } } };

  const nav = [ { label: 'Current conversation', icon: MessageCircle, action: () => { if (state.stage === 'history') dispatch({ type: 'HISTORY_CLOSE' }); else navigate(state.stage); } }, { label: 'BIM to text', icon: Camera, action: () => navigate('patientCapture') }, { label: 'Doctor voice input', icon: Mic, action: () => navigate('doctorVoice') }, { label: 'Doctor text input', icon: Keyboard, action: () => navigate('doctorText') }, { label: 'Quick medical messages', icon: Sparkles, action: () => { dispatch({ type: 'QUICK_OPEN' }); setMenuOpen(false); } }, { label: 'Conversation history', icon: History, action: () => { dispatch({ type: 'HISTORY_OPEN' }); setMenuOpen(false); } } ];

  return <div className="app-shell conversation-app single-page-app"><div className="workspace conversation-workspace" data-stage={state.stage}>
    <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <div className="sidebar-top"><div className="brand-mark"><Hand size={22} strokeWidth={1.5}/></div><div><div className="brand-name">Suara Tangan</div></div><IconButton icon={Menu} label="Menu" className="sidebar-menu" onClick={() => setMenuOpen(!menuOpen)}/></div>
      <div className="sidebar-content">
        <div className="session-panel"><div className="session-panel-heading"><span className={`status-dot ${state.stage !== 'idle' ? 'status-live' : ''}`}/><span>{state.stage === 'idle' ? 'Ready for a new conversation' : state.stage === 'ending' ? 'Conversation ending' : 'Conversation in progress'}</span></div><button className="primary-button" onClick={state.stage === 'idle' ? startConversation : () => { dispatch({ type: 'HISTORY_OPEN' }); setMenuOpen(false); }}>{state.stage === 'idle' ? 'New conversation' : 'View conversation'} <ArrowRight size={17}/></button></div>
        <nav className="side-nav" aria-label="Conversation navigation">{nav.map(item => <button key={item.label} disabled={(state.stage === 'idle' && item.label !== 'BIM to text') || state.stage === 'ending'} onClick={item.action}><item.icon size={18} strokeWidth={1.6}/><span>{item.label}</span></button>)}</nav>{menuOpen && <button className="history-link" onClick={() => { setDemoOpen(true); setMenuOpen(false); }}><Sparkles size={17}/><span>Developer demo</span><ArrowRight size={15}/></button>}{state.stage !== 'idle' && <button className="history-link end-link" onClick={endRequest}><X size={17}/><span>End conversation</span><ArrowRight size={15}/></button>}</div>
      
    </aside>

    <main className="main-area"><header className="topbar"><div className="breadcrumb"><IconButton icon={ArrowLeft} label="Back" onClick={goBack} disabled={!state.backStack.length}/><IconButton icon={Menu} label="Open navigation" onClick={() => setMenuOpen(true)}/></div><div className="top-actions"><IconButton icon={History} label="Conversation history" onClick={() => dispatch({ type: 'HISTORY_OPEN' })} disabled={state.stage === 'idle'}/></div></header>
      <div className="page-heading"><div><h2>{state.stage === 'idle' ? 'A clearer way to communicate.' : stageName[state.stage]}</h2></div><div className="heading-actions">{state.stage !== 'idle' && <button className="text-button" onClick={endRequest}>End conversation <X size={16}/></button>}</div></div>
      <div className="content-grid"><section className="main-card interaction-card"><div className="card-topline"><div className="card-icons"><IconButton icon={Maximize} label="Fullscreen patient view" onClick={patientFullscreen}/><IconButton icon={MoreHorizontal} label="More options" onClick={() => setMenuOpen(!menuOpen)}/></div></div>
        {state.stage === 'idle' && <div className="welcome-content"><WelcomeAnimation/><button className="big-dark-button" onClick={() => navigate('patientCapture')}><Camera size={18}/> Translate BIM to text <ArrowRight size={18}/></button><button className="text-button welcome-conversation" onClick={startConversation}>Start guided conversation <ArrowRight size={16}/></button></div>}

        {state.stage === 'introduction' && <div className="conversation-screen introduction-screen"><WelcomeAnimation introduction/><h2>Welcome to SuaraTangan</h2><p>{introduction}</p><span className="mock-status">Demo introduction</span><div className="split-actions"><button className="secondary-wide" onClick={finishIntro}>Skip</button><button className="big-dark-button" onClick={introStart}><Play size={17}/> Start introduction</button></div>{state.introPlaying && <span className="mock-status">Playing mock introduction…</span>}</div>}

        {state.stage === 'direction' && <div className="conversation-screen direction-screen"><h2>Who is communicating?</h2><div className="direction-choices"><button onClick={() => dispatch({ type: 'CHOOSE_DIRECTION', direction: 'patient' })}><span className="direction-choice-icon"><Hand size={32} strokeWidth={1.5}/></span><strong>Patient signs</strong><ArrowRight size={19}/></button><button onClick={() => dispatch({ type: 'CHOOSE_DIRECTION', direction: 'doctor' })}><span className="direction-choice-icon"><Mic size={32} strokeWidth={1.5}/></span><strong>Doctor speaks</strong><ArrowRight size={19}/></button></div></div>}

        {state.stage === 'question' && <div className="conversation-screen question-screen"><h2>What problem are you experiencing?</h2><div className="question-visual"><div className="black-ring"><Play size={27} fill="white"/></div><span>Mock BIM playback placeholder</span></div><div className="question-actions"><button className="secondary-wide" onClick={replayBim}><RotateCcw size={17}/> Replay question</button><button className="big-dark-button" onClick={beginPatientResponse}><Camera size={18}/> Start patient response <ArrowRight size={17}/></button></div></div>}

        {state.stage === 'patientCapture' && <div className="conversation-screen capture-screen"><h2>Record your signs</h2><BimTranslator cameraError={cameraError} stream={stream} onCandidate={candidate => dispatch({ type: 'PATIENT_RESULT', candidate })}/></div>}


        {state.stage === 'patientProcessing' && <div className="conversation-screen processing-screen"><LoadingIndicator label="Checking your signs…"/><h2>Checking the sign…</h2></div>}

        {state.stage === 'patientConfirm' && <div className="conversation-screen patient-confirm-screen"><span className="review-step">REVIEW YOUR TRANSLATION</span><h2>{state.candidate?.phraseReview ? 'Let’s check your signs' : 'Is this what you mean?'}</h2><p className="patient-review-description">Check the meaning before sharing it with your doctor.</p>{state.candidate?.phraseReview ? <PhraseGroupEditor words={state.candidate.phraseReview.words} sentence={state.candidate.phraseReview.sentence} onCancel={() => dispatch({ type: 'PATIENT_RETRY' })} onSentence={sentence => dispatch({ type: 'PATIENT_RESULT', candidate: { text: sentence.en + ' / ' + sentence.ms, confidence: state.candidate!.confidence, source: 'model', status: 'candidate', uncertain: state.candidate!.uncertain } })}/> : <><div className="candidate-visual"><div className="candidate-icon"><Hand size={48} strokeWidth={1}/></div><div><span className="review-step">YOUR MESSAGE</span><h3>{state.candidate?.text}</h3>{(state.candidate?.uncertain || state.candidate?.status === 'low') && <strong role="status">Uncertain translation — please check carefully.</strong>}</div></div><div className="split-actions patient-review-actions"><button className="secondary-wide" onClick={() => dispatch({ type: 'PATIENT_RETRY' })}><RotateCcw size={17}/> Record again</button><button className="big-dark-button" disabled={state.candidate?.status === 'low'} onClick={patientConfirm}><Check size={18}/> Yes, confirm</button></div></>}</div>}

        {state.stage === 'doctorPatient' && <div className="conversation-screen doctor-patient-screen"><h2>Patient’s confirmed translation</h2><div className="confirmed-patient-text"><h3>{latestPatient?.text}</h3><button className="secondary-wide" onClick={() => latestPatient && speakText(latestPatient.text)}><Volume2 size={18}/> Listen to translation</button></div><button className="big-dark-button" onClick={() => navigate('patientCapture')}><Camera size={18}/> Record another sentence</button><div className="split-actions"><button className="secondary-wide" onClick={() => dispatch({ type: 'VOICE_READY' })}><Mic size={18}/> Reply by voice</button><button className="secondary-wide" onClick={() => dispatch({ type: 'TEXT_READY' })}><Keyboard size={18}/> Reply by text</button></div></div>}

        {['doctorVoice', 'doctorListening'].includes(state.stage) && <div className="conversation-screen voice-screen"><div className="translation-direction"><span>🇬🇧 {sourceLanguage === 'en-SG' ? 'English' : 'Bahasa Melayu'}</span><span className="direction-circle"><ArrowRight size={18}/></span><span>🇲🇾 BIM</span></div>{latestPatient && <div className="latest-message"><strong>{latestPatient.text}</strong><button aria-label="Listen to patient message" onClick={() => speakText(latestPatient.text)}><Volume2 size={17}/></button></div>}<div className="voice-main"><h2>{state.stage === 'doctorListening' ? state.draft || 'Listening…' : 'What would you like to say?'}</h2><button className={'microphone-orb ' + (state.stage === 'doctorListening' ? 'microphone-orb-active' : '')} aria-label={state.stage === 'doctorListening' ? 'Stop speaking' : 'Start speaking'} aria-pressed={state.stage === 'doctorListening'} onClick={() => state.stage === 'doctorListening' ? stopListening() : void voiceStart()}><SpeakingIndicator listening={state.stage === 'doctorListening'} levelRef={voiceLevel}/><span className="mic-orbit"/></button></div><div className="voice-bottom"><button className="round-option" aria-label="Switch to text input" onClick={() => { speech.current.stop(false); dispatch({ type: 'TEXT_READY' }); }}><Keyboard size={21}/></button>{state.stage === 'doctorListening' && <span className="voice-centre-status" role="status">{voiceSource === 'mock' ? 'Mock recording' : 'Recording'}</span>}<button className="round-option" aria-label="Quick medical messages" onClick={() => dispatch({ type: 'QUICK_OPEN' })}><Sparkles size={21}/></button></div><div className="voice-options"><label>Source language <select value={sourceLanguage} onChange={event => setSourceLanguage(event.target.value as 'en-SG' | 'ms-MY')}><option value="en-SG">English (Singapore)</option><option value="ms-MY">Bahasa Melayu</option></select></label><button onClick={() => dispatch({ type: 'HISTORY_OPEN' })}><History size={15}/> History</button></div><button className="mock-voice-link" onClick={() => { setForceMockSpeech(true); void voiceStart(true); }}>Use mock speech input</button></div>}

        {state.stage === 'doctorText' && <div className="conversation-screen text-screen"><div className="translation-direction"><span>🇬🇧 {sourceLanguage === 'en-SG' ? 'English' : 'Bahasa Melayu'}</span><span className="direction-circle"><ArrowRight size={18}/></span><span>🇲🇾 BIM</span></div><h2>Type your message</h2><div className="text-area-wrap"><textarea aria-label="Doctor message" value={state.draft} onChange={event => dispatch({ type: 'DRAFT', text: event.target.value })} placeholder="Enter a medical message…" rows={7}/><div><button aria-label="Switch to microphone" onClick={() => dispatch({ type: 'VOICE_READY' })}><Mic size={19}/></button></div></div><button className="big-dark-button" disabled={!state.draft.trim()} onClick={() => dispatch({ type: 'DOCTOR_REVIEW', method: 'text' })}>Review message <ArrowRight size={18}/></button><button className="secondary-wide" onClick={() => dispatch({ type: 'QUICK_OPEN' })}><Sparkles size={16}/> Quick medical messages</button></div>}

        {state.stage === 'doctorConfirm' && <div className="conversation-screen doctor-confirm-screen"><h2>Is this exactly what you said?</h2><div className="source-message"><div className="source-message-head"><span>🇬🇧 {sourceLanguage === 'en-SG' ? 'English' : 'Bahasa Melayu'}</span><button onClick={() => speakText(state.draft, sourceLanguage)}><Volume2 size={18}/> Listen</button></div><textarea aria-label="Edit doctor transcription" value={state.draft} onChange={event => dispatch({ type: 'DRAFT', text: event.target.value })} rows={5}/></div><div className="translation-indicator"><span className="direction-circle"><ArrowRight size={18}/></span><strong>🇲🇾 Bahasa Isyarat Malaysia</strong></div>{unsupportedMessage && <div className="mock-note"><ShieldCheck size={17}/><div><strong>No matching BIM video</strong></div></div>}<div className="confirm-controls"><button onClick={() => { dispatch({ type: 'TEXT_READY' }); setUnsupportedMessage(''); }}><Type size={20}/> No · Edit message</button><button onClick={() => { dispatch({ type: 'DRAFT', text: '' }); dispatch({ type: 'VOICE_READY' }); setUnsupportedMessage(''); }}><RotateCcw size={20}/> Redo voice</button></div><button className="big-dark-button" disabled={!state.draft.trim()} onClick={doctorSend}><Check size={18}/> Yes · Confirm and translate</button><button className="secondary-wide" onClick={() => dispatch({ type: 'QUICK_OPEN' })}>Browse supported messages <ArrowRight size={16}/></button></div>}

        {state.stage === 'bimPlayback' && <div className="conversation-screen playback-main"><h2>{state.activeTemplate?.text}</h2><div className="playback-placeholder"><div className="black-ring"><Play size={28} fill="white"/></div><span>MOCK BIM VIDEO PLACEHOLDER</span></div><button className="big-dark-button" onClick={beginPatientResponse}><Camera size={18}/> Start patient response <ArrowRight size={17}/></button></div>}

        {state.stage === 'quick' && <div className="conversation-screen quick-screen"><h2>Quick medical messages</h2><div className="quick-categories">{demoCategories.map(category => <button key={category} className={category === quickCategory ? 'quick-active' : ''} onClick={() => setQuickCategory(category)}>{category}</button>)}</div><div className="quick-search"><Search size={18}/><input aria-label="Search quick messages" value={quickSearch} onChange={event => setQuickSearch(event.target.value)} placeholder="Find a message"/></div><div className="quick-list">{filteredQuick.map(template => <button key={template.id} onClick={() => quickSelect(template)}><span className="quick-icon"><MessageCircle size={20}/></span><span><strong>{template.text}</strong></span><ArrowRight size={17}/></button>)}</div></div>}

        {(state.stage === 'history' || state.stage === 'ending') && <div className="conversation-screen history-screen"><h2>{state.stage === 'ending' ? 'Review before closing' : 'Conversation history'}</h2><div className="history-list">{state.messages.length ? state.messages.map(item => <div key={item.id} className={`history-message history-${item.sender}`}><div className="history-meta"><strong>{item.sender === 'doctor' ? 'Doctor' : 'Patient'}</strong></div><p>{item.text}</p><div className="history-footer"><button onClick={() => replayMessage(item)}>{item.sender === 'patient' ? <Volume2 size={15}/> : <Play size={15}/>} Replay</button></div></div>) : <div className="empty-history"><History size={37}/><p>No confirmed messages yet.</p></div>}</div>{state.stage === 'ending' ? <div className="split-actions"><button className="secondary-wide" onClick={() => dispatch({ type: 'END_CANCEL' })}>Continue conversation</button><button className="big-dark-button" onClick={closeConversation}>Close and clear <X size={17}/></button></div> : <button className="secondary-wide" onClick={() => dispatch({ type: 'HISTORY_CLOSE' })}><ArrowLeft size={17}/> Return to conversation</button>}</div>}

        {state.error && state.stage !== 'idle' && <div className="inline-error" role="alert"><ShieldCheck size={16}/>{state.error}</div>}
      </section>

      <aside className="right-column"><div className="preview-card"><div className="card-topline"><IconButton icon={MoreHorizontal} label="View history" onClick={() => dispatch({ type: 'HISTORY_OPEN' })} disabled={state.stage === 'idle'}/></div><div className="language-pill"><div className="flag">🇲🇾</div><div><strong>English / Bahasa Melayu → BIM</strong></div><ChevronDown size={15}/></div><div className="context-copy"><h3>{stageName[state.stage]}</h3><div className="context-facts"><div><span>Speaker</span><strong>{['patientCapture', 'patientProcessing', 'patientConfirm'].includes(state.stage) ? 'Patient' : 'Doctor'}</strong></div><div><span>Latest patient</span><strong>{latestPatient?.text ?? 'None confirmed'}</strong></div><div><span>Latest doctor</span><strong>{latestDoctor?.text ?? 'None confirmed'}</strong></div>{state.stage === 'patientConfirm' && <div><span>Pending candidate</span><strong>Model · {((state.candidate?.confidence ?? 0) * 100).toFixed(1)}%</strong></div>}</div></div><div className="signal-pattern" aria-hidden="true"/></div>
        <div className="exchange-icon"><ArrowRight size={18}/><ArrowLeft size={18}/></div>
        <div className="translation-card"><div className="translation-head"><div><IconButton icon={Maximize} label="Fullscreen playback" onClick={() => document.querySelector('.translation-card')?.requestFullscreen?.()}/><IconButton icon={playing ? Pause : Play} label={playing ? 'Pause playback' : 'Play playback'} onClick={() => setPlaying(!playing)} disabled={!playbackAvailable}/></div></div><div className="translation-content"><div className="black-visual"><button className="black-ring" onClick={() => setPlaying(!playing)} disabled={!playbackAvailable} aria-label={playing ? 'Pause mock BIM playback' : 'Play mock BIM playback'}>{playing ? <Pause size={25} fill="white"/> : <Play size={25} fill="white"/>}</button></div><span className="translation-kicker">{playbackAvailable ? 'MOCK BIM PLAYBACK' : 'VIDEO UNAVAILABLE'}</span><h3>{activeText || 'BIM message appears here.'}</h3></div><div className="playback-progress"><input aria-label="Mock playback progress" type="range" min="0" max="100" value={progress} onChange={event => setProgress(Number(event.target.value))} disabled={!playbackAvailable}/><div><span>{Math.floor(progress)}% mock progress</span><select aria-label="Playback speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select></div></div><div className="translation-bottom"><span><span className="small-white-dot"/> {playing ? 'Playing' : 'Ready to replay'}</span><button onClick={replayBim} disabled={!playbackAvailable}>Replay <RotateCcw size={15}/></button></div>{state.stage === 'bimPlayback' && <button className="single-playback-continue" onClick={beginPatientResponse}><Camera size={18}/> Start patient response <ArrowRight size={17}/></button>}</div>
      </aside></div>
    </main>
    {menuOpen && <button className="menu-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)}/>}
    {demoOpen && <div className="demo-backdrop" role="presentation" onClick={() => setDemoOpen(false)}><div className="demo-popover" role="dialog" aria-modal="true" aria-label="Developer demo controls" onClick={event => event.stopPropagation()}><div className="card-topline"><h2>Developer demo</h2><IconButton icon={X} label="Close demo" onClick={() => setDemoOpen(false)}/></div><label>Speech recognition<select value={speechMode} onChange={event => setSpeechMode(event.target.value as SpeechMode)}><option value="success">Successful</option><option value="incorrect">Incorrect transcript</option><option value="unsupported">No recognised speech</option><option value="denied">Microphone denied</option></select></label><label><input type="checkbox" checked={forceMockSpeech} onChange={event => setForceMockSpeech(event.target.checked)}/> Force mock speech</label><label><input type="checkbox" checked={cameraDenied} onChange={event => setCameraDenied(event.target.checked)}/> Camera permission denied</label><label><input type="checkbox" checked={missingBim} onChange={event => setMissingBim(event.target.checked)}/> Missing BIM video</label><button className="secondary-wide" onClick={resetDemo}><RotateCcw size={16}/> Reset demo</button></div></div>}
  </div></div>;
}

export default App;
