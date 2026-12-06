import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const mockModule = 'data:text/javascript,' + encodeURIComponent('export const scenarioDoctorReplies = ["Please rest."]; export const initialQuestion = {id:"initial",text:"Hello"};');
async function loadTs(path) {
  const source = (await readFile(new URL(path, import.meta.url), 'utf8')).replace("from '../mock'", `from '${mockModule}'`);
  return import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText).toString('base64'));
}
const { SpeechInput, VOICE_SILENCE_MS, requestMicrophoneAccess } = await loadTs('../src/services/speech.ts');
const { conversationReducer, initialState } = await loadTs('../src/state/conversation.ts');

test('page-entry microphone permission requests audio only and releases the stream immediately', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let resolvePermission, stopped = 0, constraints;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: value => {
    constraints = value;
    return new Promise(resolve => { resolvePermission = resolve; });
  } } } });
  try {
    const pending = requestMicrophoneAccess();
    assert.deepEqual(constraints, { audio: true, video: false });
    resolvePermission({ getTracks: () => [{ stop() { stopped++; } }] });
    await pending;
    assert.equal(stopped, 1); // Also releases a permission grant arriving after navigation.
    navigator.mediaDevices.getUserMedia = async () => { throw new Error('NotAllowedError'); };
    await assert.rejects(requestMicrophoneAccess(), /permission was denied/);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
    else delete globalThis.navigator;
  }
});

test('BIM camera requests video without microphone access', async () => {
  const { openSignCamera, stopMediaStream } = await loadTs('../src/services/camera.ts');
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let constraints, stopped = 0;
  const stream = { getTracks: () => [{ stop() { stopped++; } }] };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async value => { constraints = value; return stream; } } } });
  try {
    assert.equal(await openSignCamera(), stream);
    assert.equal(constraints.audio, false);
    assert.ok(constraints.video);
    stopMediaStream(stream);
    assert.equal(stopped, 1);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
    else delete globalThis.navigator;
  }
});

test('introduction is the first screen and closing resets both data and navigation', () => {
  assert.equal(initialState.stage, 'introduction');
  assert.deepEqual(initialState.backStack, []);
  assert.equal(conversationReducer(initialState, { type: 'BACK' }), initialState);
  let state = conversationReducer(initialState, { type: 'INTRO_DONE' });
  state = conversationReducer(state, { type: 'CHOOSE_DIRECTION', direction: 'doctor' });
  state = conversationReducer(state, { type: 'END_REQUEST' });
  assert.deepEqual(conversationReducer(state, { type: 'END_CLOSE' }), initialState);
});

test('Back follows actual screens and preserves confirmed messages and unsent drafts', () => {
  let state = conversationReducer(initialState, { type: 'INTRO_DONE' });
  state = conversationReducer(state, { type: 'CHOOSE_DIRECTION', direction: 'doctor' });
  state = conversationReducer(state, { type: 'TEXT_READY' });
  state = conversationReducer(state, { type: 'DRAFT', text: 'Please rest.' });
  state = conversationReducer(state, { type: 'DOCTOR_REVIEW', method: 'text' });
  const messages = [{ id: 'confirmed', text: 'Confirmed patient message' }];
  state = { ...state, messages };
  state = conversationReducer(state, { type: 'BACK' });
  assert.equal(state.stage, 'doctorText');
  assert.equal(state.draft, 'Please rest.');
  assert.equal(state.messages, messages);
  for (const stage of ['doctorVoice', 'direction', 'introduction']) {
    state = conversationReducer(state, { type: 'BACK' });
    assert.equal(state.stage, stage);
  }
});

test('Back and overlay close never restore a stopped recording or processing phase', () => {
  let state = conversationReducer(initialState, { type: 'INTRO_DONE' });
  state = conversationReducer(state, { type: 'CHOOSE_DIRECTION', direction: 'doctor' });
  state = conversationReducer(state, { type: 'LISTENING' });
  state = conversationReducer(state, { type: 'HISTORY_OPEN' });
  assert.equal(conversationReducer(state, { type: 'BACK' }).stage, 'doctorVoice');
  assert.equal(conversationReducer(state, { type: 'HISTORY_CLOSE' }).stage, 'doctorVoice');
  state = conversationReducer({ ...state, stage: 'patientProcessing' }, { type: 'END_REQUEST' });
  assert.equal(conversationReducer(state, { type: 'BACK' }).stage, 'patientCapture');
  assert.equal(conversationReducer(state, { type: 'END_CANCEL' }).stage, 'patientCapture');
});

test('Back skips confirmations already consumed instead of duplicating a confirmed message', () => {
  let state = conversationReducer(initialState, { type: 'INTRO_DONE' });
  state = conversationReducer(state, { type: 'CHOOSE_DIRECTION', direction: 'patient' });
  state = conversationReducer(state, { type: 'PATIENT_PROCESS' });
  state = conversationReducer(state, { type: 'PATIENT_RESULT', candidate: { text: 'Pain', confidence: .9, source: 'model', status: 'candidate' } });
  state = conversationReducer(state, { type: 'PATIENT_CONFIRM' });
  assert.equal(state.messages.length, 1);
  state = conversationReducer(state, { type: 'BACK' });
  assert.equal(state.stage, 'patientCapture');
  assert.equal(state.messages.length, 1);
  assert.equal(conversationReducer(state, { type: 'PATIENT_CONFIRM' }).messages.length, 1);
});

test('two seconds of acoustic silence stops tracks and opens confirmation exactly once', async () => {
  let now = 0, stopped = 0, closed = 0, aborted = 0, stopRequests = 0, rmsSample = 128, frame, recognizer;
  const intervals = new Map();
  const originalNow = Date.now;
  const saved = new Map(['window', 'navigator', 'AudioContext', 'requestAnimationFrame', 'cancelAnimationFrame'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  class Recognition {
    constructor() { recognizer = this; }
    start() {}
    stop() { stopRequests++; }
    abort() { aborted++; }
  }
  const stream = { getTracks: () => [{ stop() { stopped++; } }] };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
  globalThis.window = { SpeechRecognition: Recognition, setInterval(fn) { const id = intervals.size + 1; intervals.set(id, fn); return id; }, clearInterval(id) { intervals.delete(id); }, setTimeout() { return 100; }, clearTimeout() {} };
  globalThis.AudioContext = class {
    resume() { return Promise.resolve(); }
    close() { closed++; return Promise.resolve(); }
    createAnalyser() { return { fftSize: 256, getByteTimeDomainData(samples) { samples.fill(rmsSample); } }; }
    createMediaStreamSource() { return { connect() {} }; }
  };
  globalThis.requestAnimationFrame = fn => { frame = fn; return 1; };
  globalThis.cancelAnimationFrame = () => { frame = null; };
  Date.now = () => now;
  try {
    const speech = new SpeechInput();
    let state = { ...initialState, stage: 'doctorVoice' }, finishes = 0;
    const dispatch = action => { state = conversationReducer(state, action); };
    const options = { mode: 'success', forceMock: false, turn: 0, language: 'en-SG', onText: text => dispatch({ type: 'DRAFT', text }), onLevel() {}, onError: message => assert.fail(message), onFinish(result) { finishes++; dispatch({ type: 'DRAFT', text: result.transcript }); dispatch({ type: 'DOCTOR_REVIEW', method: 'voice' }); } };
    assert.equal(await speech.start(options), 'browser');
    dispatch({ type: 'LISTENING' });
    recognizer.onresult({ results: [[{ transcript: 'Please' }]] });
    now = 1000; rmsSample = 140; frame(); // Sound resets the deadline.
    rmsSample = 128; now = 2999; frame();
    for (const tick of intervals.values()) tick();
    assert.equal(finishes, 0);
    now = 3000;
    for (const tick of [...intervals.values()]) tick();
    assert.equal(stopRequests, 1);
    assert.equal(finishes, 0);
    recognizer.onresult({ results: [[{ transcript: 'Please rest.' }]] });
    recognizer.onend();
    assert.equal(VOICE_SILENCE_MS, 2000);
    assert.equal(state.stage, 'doctorConfirm');
    assert.equal(state.draft, 'Please rest.');
    assert.equal(stopped, 1); assert.equal(closed, 1); assert.equal(aborted, 1);
    assert.equal(intervals.size, 0); assert.equal(frame, null);
    speech.finish('browser'); assert.equal(finishes, 1);

    // Silence from the start still opens review without inventing a transcript.
    now = 4000;
    state = { ...initialState, stage: 'doctorVoice' };
    await speech.start(options); dispatch({ type: 'LISTENING' });
    now = 6000; for (const tick of [...intervals.values()]) tick();
    recognizer.onend();
    assert.equal(state.stage, 'doctorConfirm'); assert.equal(state.draft, '');

    // A cancelled permission request must not restart recording later.
    let resolvePermission;
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { resolvePermission = resolve; });
    const pending = speech.start(options);
    speech.stop(false);
    resolvePermission(stream);
    assert.equal(await pending, 'failed');
    assert.equal(intervals.size, 0);
    assert.equal(stopped, 3);
  } finally {
    Date.now = originalNow;
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('BIM results open confirmation directly and remain unsent until patient approval', () => {
  let state = conversationReducer(initialState, { type: 'INTRO_DONE' });
  state = conversationReducer(state, { type: 'CHOOSE_DIRECTION', direction: 'patient' });
  const candidate = { text: 'My head hurts. / Kepala saya sakit.', confidence: .9, source: 'model', status: 'candidate' };
  state = conversationReducer(state, { type: 'PATIENT_RESULT', candidate });
  assert.equal(state.stage, 'patientConfirm');
  assert.equal(state.messages.length, 0);
  const retry = conversationReducer(state, { type: 'PATIENT_RETRY' });
  assert.equal(retry.stage, 'patientCapture');
  assert.equal(retry.candidate, null);
  assert.equal(retry.messages.length, 0);
  state = conversationReducer(state, { type: 'PATIENT_CONFIRM' });
  assert.equal(state.stage, 'doctorPatient');
  assert.equal(state.messages.length, 1);
  assert.equal(state.messages[0].text, candidate.text);
});

test('phrase clarification must be resolved on confirmation before sharing a BIM message', () => {
  let state = { ...initialState, stage: 'patientCapture' };
  const candidate = { text: '', confidence: .7, source: 'model', status: 'candidate', phraseReview: { sentence: { status: 'clarification', groups: [] }, words: [] } };
  state = conversationReducer(state, { type: 'PATIENT_RESULT', candidate });
  assert.equal(state.stage, 'patientConfirm');
  assert.equal(conversationReducer(state, { type: 'PATIENT_CONFIRM' }), state);
  state = conversationReducer(state, { type: 'PATIENT_RESULT', candidate: { ...candidate, text: 'My head hurts.', phraseReview: undefined } });
  assert.equal(state.stage, 'patientConfirm');
  assert.equal(state.messages.length, 0);
  state = conversationReducer(state, { type: 'PATIENT_CONFIRM' });
  assert.equal(state.messages.length, 1);
});
