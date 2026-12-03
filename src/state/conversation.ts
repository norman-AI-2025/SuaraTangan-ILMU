import { initialQuestion, type ConversationMessage, type InputMethod, type PatientCandidate, type Template } from '../mock';

export type Stage = 'idle' | 'introduction' | 'direction' | 'question' | 'patientCapture' | 'patientProcessing' | 'patientConfirm' | 'doctorPatient' | 'doctorVoice' | 'doctorListening' | 'doctorText' | 'doctorConfirm' | 'bimPlayback' | 'quick' | 'history' | 'ending';
export type ConversationState = {
  stage: Stage;
  previousStage: Stage;
  messages: ConversationMessage[];
  candidate: PatientCandidate | null;
  draft: string;
  draftMethod: 'voice' | 'text';
  activeTemplate: Template | null;
  playbackStatus: 'mock' | 'unavailable';
  patientTurn: number;
  doctorTurn: number;
  error: string;
  introPlaying: boolean;
  backStack: Stage[];
};
export const initialState: ConversationState = { stage: 'introduction', previousStage: 'introduction', messages: [], candidate: null, draft: '', draftMethod: 'voice', activeTemplate: null, playbackStatus: 'unavailable', patientTurn: 0, doctorTurn: 0, error: '', introPlaying: false, backStack: [] };
type Action =
  | { type: 'START' } | { type: 'BACK' } | { type: 'INTRO_PLAY' } | { type: 'INTRO_DONE' } | { type: 'CHOOSE_DIRECTION'; direction: 'patient' | 'doctor' } | { type: 'QUESTION_DONE' }
  | { type: 'PATIENT_PROCESS' } | { type: 'PATIENT_RESULT'; candidate: PatientCandidate | null }
  | { type: 'PATIENT_RETRY' } | { type: 'PATIENT_CONFIRM' } | { type: 'VOICE_READY' }
  | { type: 'LISTENING' } | { type: 'TEXT_READY' } | { type: 'DRAFT'; text: string }
  | { type: 'DOCTOR_REVIEW'; method: 'voice' | 'text' }
  | { type: 'AVATAR_PREVIEW_CONFIRMED'; text: string }
  | { type: 'DOCTOR_SEND'; template: Template; status: 'mock' | 'unavailable'; method: InputMethod }
  | { type: 'QUICK_OPEN' } | { type: 'QUICK_UNAVAILABLE'; text: string }
  | { type: 'PLAYBACK_DONE' } | { type: 'HISTORY_OPEN' } | { type: 'HISTORY_CLOSE' }
  | { type: 'END_REQUEST' } | { type: 'END_CANCEL' } | { type: 'END_CLOSE' }
  | { type: 'NAVIGATE'; stage: Stage }
  | { type: 'PLAY_HISTORY_TEMPLATE'; template: Template }
  | { type: 'ERROR'; message: string };

const message = (sender: 'doctor' | 'patient', text: string, input: InputMethod, playback: ConversationMessage['playback'], confidence?: number, templateId?: string): ConversationMessage => ({ id: crypto.randomUUID(), sender, text, at: new Date().toISOString(), input, confidence, templateId, playback });

function transition(state: ConversationState, action: Exclude<Action, { type: 'BACK' }>): ConversationState {
  switch (action.type) {
    case 'AVATAR_PREVIEW_CONFIRMED': return ['doctorText', 'doctorConfirm'].includes(state.stage) && action.text.trim() ? { ...state, messages: [...state.messages, message('doctor', action.text, state.stage === 'doctorText' ? 'text' : state.draftMethod, 'prototype')] } : state;
    case 'START': return { ...initialState, stage: 'introduction', activeTemplate: initialQuestion };
    case 'INTRO_PLAY': return state.stage === 'introduction' ? { ...state, introPlaying: true } : state;
    case 'INTRO_DONE': return state.stage === 'introduction' ? { ...state, stage: 'direction', introPlaying: false, activeTemplate: initialQuestion } : state;
    case 'CHOOSE_DIRECTION': return state.stage === 'direction' ? { ...state, stage: action.direction === 'patient' ? 'patientCapture' : 'doctorVoice', activeTemplate: null, error: '' } : state;
    case 'QUESTION_DONE': return state.stage === 'question' ? { ...state, stage: 'patientCapture', messages: state.messages.some(item => item.input === 'initial') ? state.messages : [...state.messages, message('doctor', initialQuestion.text, 'initial', 'mock', undefined, initialQuestion.id)] } : state;
    case 'PATIENT_PROCESS': return state.stage === 'patientCapture' ? { ...state, stage: 'patientProcessing', error: '' } : state;
    case 'PATIENT_RESULT': return ['patientCapture', 'patientProcessing', 'patientConfirm'].includes(state.stage) ? { ...state, stage: action.candidate ? 'patientConfirm' : 'patientCapture', candidate: action.candidate, error: action.candidate ? '' : 'No reliable sign match. Try again or ask the doctor for help.' } : state;
    case 'PATIENT_RETRY': return state.stage === 'patientConfirm' ? { ...state, stage: 'patientCapture', candidate: null, error: '' } : state;
    case 'PATIENT_CONFIRM': return state.stage === 'patientConfirm' && state.candidate?.status === 'candidate' && !state.candidate.phraseReview ? { ...state, stage: 'doctorPatient', messages: [...state.messages, message('patient', state.candidate.text, 'sign', 'not-applicable', state.candidate.confidence)], patientTurn: state.patientTurn + 1, candidate: null, draft: '', error: '' } : state;
    case 'VOICE_READY': return ['doctorPatient', 'doctorText', 'doctorConfirm', 'doctorListening', 'doctorVoice'].includes(state.stage) ? { ...state, stage: 'doctorVoice', error: '' } : state;
    case 'LISTENING': return state.stage === 'doctorVoice' ? { ...state, stage: 'doctorListening', error: '' } : state;
    case 'TEXT_READY': return ['doctorPatient', 'doctorVoice', 'doctorListening', 'doctorConfirm', 'doctorText'].includes(state.stage) ? { ...state, stage: 'doctorText', error: '' } : state;
    case 'DRAFT': return ['doctorVoice', 'doctorListening', 'doctorText', 'doctorConfirm'].includes(state.stage) ? { ...state, draft: action.text } : state;
    case 'DOCTOR_REVIEW': return ['doctorVoice', 'doctorListening', 'doctorText'].includes(state.stage) && (state.draft.trim() || action.method === 'voice') ? { ...state, stage: 'doctorConfirm', draftMethod: action.method, error: '' } : state;
    case 'DOCTOR_SEND': return ['doctorConfirm', 'quick'].includes(state.stage) && action.status === 'mock' ? { ...state, stage: 'bimPlayback', activeTemplate: action.template, playbackStatus: action.status, messages: [...state.messages, message('doctor', action.template.text, action.method, action.status, undefined, action.template.id)], doctorTurn: state.doctorTurn + (action.method === 'quick' ? 0 : 1), draft: '', error: '' } : state;
    case 'QUICK_OPEN': return state.stage !== 'idle' && state.stage !== 'ending' ? { ...state, previousStage: state.stage, stage: 'quick', error: '' } : state;
    case 'QUICK_UNAVAILABLE': return state.stage === 'quick' ? { ...state, error: `No reviewed BIM video is available for “${action.text}”. Choose another message or ask for human assistance.` } : state;
    case 'PLAYBACK_DONE': return state.stage === 'bimPlayback' ? { ...state, stage: 'patientCapture' } : state;
    case 'HISTORY_OPEN': return state.stage !== 'idle' && state.stage !== 'ending' ? { ...state, previousStage: state.stage, stage: 'history' } : state;
    case 'HISTORY_CLOSE': return state.stage === 'history' ? { ...state, stage: stableStage(state.previousStage) } : state;
    case 'END_REQUEST': return state.stage !== 'idle' ? { ...state, previousStage: state.stage, stage: 'ending' } : state;
    case 'END_CANCEL': return state.stage === 'ending' ? { ...state, stage: stableStage(state.previousStage) } : state;
    case 'END_CLOSE': return state.stage === 'ending' ? initialState : state;
    case 'NAVIGATE': return state.stage !== 'idle' && state.stage !== 'ending' ? { ...state, stage: action.stage, error: '' } : state;
    case 'PLAY_HISTORY_TEMPLATE': return { ...state, activeTemplate: action.template, playbackStatus: 'mock' };
    case 'ERROR': return { ...state, error: action.message };
  }
}

// Never return to a transient recording/processing state after its resources
// have stopped. Confirmed messages survive navigation and cannot be re-added.
const stableStage = (stage: Stage): Stage => stage === 'doctorListening' ? 'doctorVoice' : stage === 'patientProcessing' ? 'patientCapture' : stage;

export function conversationReducer(state: ConversationState, action: Action): ConversationState {
  if (action.type === 'BACK') {
    const backStack = [...state.backStack];
    while (backStack.length) {
      const stage = stableStage(backStack.pop()!);
      if (stage === state.stage || stage === 'patientConfirm' && !state.candidate || stage === 'doctorConfirm' && !state.draft.trim() || stage === 'bimPlayback' && !state.activeTemplate) continue;
      return { ...state, stage, backStack, error: '', introPlaying: false };
    }
    return state;
  }
  const next = transition(state, action);
  if (action.type === 'START' || action.type === 'END_CLOSE' || next.stage === state.stage) return next;
  const previous = stableStage(state.stage);
  const backStack = [...state.backStack];
  if (backStack.at(-1) === next.stage) backStack.pop();
  else if (previous !== next.stage && backStack.at(-1) !== previous) backStack.push(previous);
  return { ...next, backStack: backStack.slice(-50) };
}
