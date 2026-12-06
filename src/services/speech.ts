import { scenarioDoctorReplies, type SpeechMode } from '../mock';

export const VOICE_SILENCE_MS = 2_000;

/** Request page-entry permission without starting listening or retaining audio. */
export async function requestMicrophoneAccess(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is unavailable. Check browser microphone permissions or use text input.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach(track => track.stop());
  } catch {
    throw new Error('Microphone is unavailable or permission was denied. Allow microphone access in your browser settings, or continue with text input.');
  }
}

type Result = { transcript: string; source: 'browser' | 'mock' };
type SpeechResult = { transcript: string; isFinal: boolean };
type SpeechEvent = { results: ArrayLike<ArrayLike<SpeechResult>> };
type BrowserRecognizer = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((event: SpeechEvent) => void) | null; onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void };
type LocalSpeechOptions = { langs: string[]; processLocally: true };
type LocalSpeechStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type SpeechConstructor = {
  new (): BrowserRecognizer & { processLocally?: boolean };
  available?: (options: LocalSpeechOptions) => Promise<LocalSpeechStatus>;
  install?: (options: LocalSpeechOptions) => Promise<boolean>;
};
type SpeechWindow = Window & { SpeechRecognition?: SpeechConstructor; webkitSpeechRecognition?: SpeechConstructor };
export type SpeechPackInstaller = () => Promise<boolean>;

async function findLocalSpeech(ctor: SpeechConstructor, language: string) {
  // Some browsers offer a US English pack but no Singapore English pack.
  const languages = language === 'en-SG' ? [language, 'en-US'] : [language];
  let install: SpeechPackInstaller | undefined;
  for (const lang of languages) {
    const options: LocalSpeechOptions = { langs: [lang], processLocally: true };
    let status: LocalSpeechStatus | undefined;
    try { status = await ctor.available?.(options); } catch { continue; }
    if (status === 'available') return { lang };
    if (!install && (status === 'downloadable' || status === 'downloading') && ctor.install) {
      const downloadPack = ctor.install.bind(ctor);
      install = () => downloadPack(options);
    }
  }
  if (install) return { install };
}

function recognitionError(code: string, canInstall = false) {
  switch (code) {
    case 'network': return canInstall
      ? 'The browser could not reach its speech recognition service. Download the on-device speech pack or switch to text input.'
      : 'The browser could not reach its speech recognition service. If you are using an embedded preview, open the app directly in Chrome, or switch to text input.';
    case 'not-allowed':
    case 'service-not-allowed': return 'The browser blocked speech recognition. Check your microphone and speech permissions, or switch to text input.';
    case 'audio-capture': return 'The browser could not capture microphone audio. Check your microphone or switch to text input.';
    case 'no-speech': return 'No speech was detected. Try again or switch to text input.';
    case 'language-not-supported': return 'The browser does not support speech recognition for this language. Switch to text input.';
    default: return 'The browser could not recognise speech. Try again or switch to text input.';
  }
}

export class SpeechInput {
  private recognizer: InstanceType<SpeechConstructor> | null = null;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private frame = 0;
  private timer: number | null = null;
  private silenceTimer: number | null = null;
  private finalResultTimer: number | null = null;
  private lastVoiceAt = 0;
  private transcript = '';
  private done = false;
  private generation = 0;
  private source: 'browser' | 'mock' = 'mock';
  private levelCallback: ((level: number) => void) | null = null;
  private finishCallback: ((result: Result) => void) | null = null;

  async start(options: { mode: SpeechMode; forceMock: boolean; turn: number; language: string; onText: (text: string, source: 'browser' | 'mock') => void; onLevel: (level: number) => void; onFinish: (result: Result) => void; onError: (error: string, install?: SpeechPackInstaller) => void }): Promise<'browser' | 'mock' | 'failed'> {
    this.stop(false);
    const generation = this.generation;
    this.done = false;
    this.transcript = '';
    this.finishCallback = options.onFinish;
    this.levelCallback = options.onLevel;
    if (options.mode === 'denied') { options.onError('Microphone permission denied in demo mode. Use text input or quick messages.'); return 'failed'; }
    const ctor = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
    if (!options.forceMock) {
      if (!ctor) {
        options.onError('Speech recognition is unavailable in this browser. Switch to text input or try a browser that supports speech recognition.');
        return 'failed';
      }
      let errorMessage = 'Microphone is unavailable or permission was denied. Check browser microphone permissions or switch to text input.';
      try {
        const local = ctor.available && 'processLocally' in ctor.prototype
          ? await findLocalSpeech(ctor, options.language) : undefined;
        if (generation !== this.generation) return 'failed';
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        if (generation !== this.generation) { stream.getTracks().forEach(track => track.stop()); return 'failed'; }
        this.stream = stream;
        errorMessage = 'The browser could not start speech recognition. Try again or switch to text input.';
        this.source = 'browser';
        this.context = new AudioContext();
        await this.context.resume();
        if (generation !== this.generation) return 'failed';
        const analyser = this.context.createAnalyser();
        analyser.fftSize = 256;
        this.context.createMediaStreamSource(this.stream).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        this.lastVoiceAt = Date.now();
        const animate = () => { analyser.getByteTimeDomainData(samples); const rms = Math.sqrt(samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length); const level = Math.min(1, rms * 8); options.onLevel(level); if (rms > .015) this.lastVoiceAt = Date.now(); this.frame = requestAnimationFrame(animate); };
        animate();
        this.silenceTimer = window.setInterval(() => { if (Date.now() - this.lastVoiceAt >= VOICE_SILENCE_MS) this.endRecording(); }, 50);
        this.recognizer = new ctor();
        this.recognizer.lang = local?.lang ?? options.language;
        if (local?.lang) this.recognizer.processLocally = true;
        this.recognizer.continuous = true;
        this.recognizer.interimResults = true;
        this.recognizer.onresult = event => { const text = Array.from(event.results).map(result => result[0]?.transcript ?? '').join(' ').trim(); this.transcript = text; options.onText(text, 'browser'); };
        this.recognizer.onerror = event => {
          const install = event.error === 'network' ? local?.install : undefined;
          this.stop(false);
          options.onError(recognitionError(event.error, !!install), install);
        };
        this.recognizer.onend = () => this.finish('browser');
        this.recognizer.start();
        return generation === this.generation ? 'browser' : 'failed';
      } catch {
        if (generation !== this.generation) return 'failed';
        this.stop(false);
        options.onError(errorMessage);
        return 'failed';
      }
    }
    const phrase = options.mode === 'incorrect' ? 'How long have you been experiencing the stomach pain?' : options.mode === 'unsupported' ? '' : scenarioDoctorReplies[options.turn % scenarioDoctorReplies.length];
    this.source = 'mock';
    let index = 0;
    this.timer = window.setInterval(() => {
      index = Math.min(phrase.length, index + Math.max(2, Math.ceil(phrase.length / 14)));
      this.transcript = phrase.slice(0, index);
      options.onText(this.transcript, 'mock');
      options.onLevel(.15 + Math.random() * .5);
      if (index >= phrase.length) { if (this.timer) window.clearInterval(this.timer); options.onLevel(0); this.timer = window.setTimeout(() => this.finish('mock'), VOICE_SILENCE_MS); }
    }, 145);
    return 'mock';
  }

  endRecording() {
    if (!this.recognizer) { this.finish(this.source); return; }
    if (this.finalResultTimer !== null) return;
    // Let the browser deliver its final transcript before tearing down capture.
    this.finalResultTimer = window.setTimeout(() => this.finish('browser'), 1000);
    try { this.recognizer.stop(); } catch { this.finish('browser'); }
  }

  finish(source: 'browser' | 'mock') { if (this.done) return; this.done = true; const text = this.transcript.trim(); this.stop(false); this.finishCallback?.({ transcript: text, source }); }
  stop(finish = true) { this.generation++; if (this.timer !== null) window.clearTimeout(this.timer); this.timer = null; if (this.silenceTimer !== null) window.clearInterval(this.silenceTimer); this.silenceTimer = null; if (this.finalResultTimer !== null) window.clearTimeout(this.finalResultTimer); this.finalResultTimer = null; cancelAnimationFrame(this.frame); if (this.recognizer) { const current = this.recognizer; this.recognizer = null; current.onend = null; current.onresult = null; current.onerror = null; current.abort(); } this.stream?.getTracks().forEach(track => track.stop()); this.stream = null; void this.context?.close(); this.context = null; this.levelCallback?.(0); if (finish && !this.done) this.finish(this.source); }
}

/** Prefer the device's Singapore English Siri voice when it is exposed to the browser. */
export function preferredVoice(voices: SpeechSynthesisVoice[], language = 'en-SG') {
  const locale = language.toLowerCase().replaceAll('_', '-');
  const prefix = locale.split('-')[0];
  return voices.filter(voice => voice.lang.toLowerCase().replaceAll('_', '-').split('-')[0] === prefix)
    .map(voice => ({ voice, score: (voice.lang.toLowerCase().replaceAll('_', '-') === locale ? 100 : 0)
      + (/siri/i.test(voice.name) ? 20 : 0) + (/premium|enhanced/i.test(voice.name) ? 10 : 0) + (voice.localService ? 2 : 0) }))
    .sort((a, b) => b.score - a.score)[0]?.voice;
}
export function speechVoiceLabel(language = 'en-SG') {
  if (!('speechSynthesis' in window)) return 'Speech unavailable';
  const voice = preferredVoice(window.speechSynthesis.getVoices(), language);
  return voice ? `${voice.name} · ${voice.lang}` : 'System voice · Singapore English requested';
}
let speechRequest = 0;
async function availableVoices() {
  const synth = window.speechSynthesis;
  if (synth.getVoices().length) return synth.getVoices();
  return new Promise<SpeechSynthesisVoice[]>(resolve => {
    const finish = () => { window.clearTimeout(timer); synth.removeEventListener('voiceschanged', finish); resolve(synth.getVoices()); };
    const timer = window.setTimeout(finish, 1000);
    synth.addEventListener('voiceschanged', finish, { once: true });
  });
}
export async function speakText(text: string, language = 'en-SG') {
  if (!('speechSynthesis' in window)) return false;
  const request = ++speechRequest;
  window.speechSynthesis.cancel();
  const voices = await availableVoices();
  if (request !== speechRequest) return false;
  // Patient drafts contain both translations; read only the selected language.
  const parts = text.split(' / ');
  const spoken = language.startsWith('ms') ? parts[1] ?? text : parts[0];
  const speech = new SpeechSynthesisUtterance(spoken);
  speech.lang = language;
  const voice = preferredVoice(voices, language);
  if (voice) speech.voice = voice;
  speech.rate = .95;
  window.speechSynthesis.speak(speech);
  return true;
}
export function stopSpeech() { speechRequest++; if ('speechSynthesis' in window) window.speechSynthesis.cancel(); }
