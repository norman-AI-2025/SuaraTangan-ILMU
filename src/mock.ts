import type { BimSentence, Prediction } from './services/bimRecognition';

export type Sender = 'doctor' | 'patient';
export type InputMethod = 'sign' | 'voice' | 'text' | 'quick' | 'initial';
export type ConversationMessage = { id: string; sender: Sender; text: string; at: string; input: InputMethod; confidence?: number; templateId?: string; playback: 'mock' | 'prototype' | 'unavailable' | 'not-applicable' };
export type Template = { id: string; text: string; category: string; mockVideo: boolean };
export type RecognitionMode = 'success' | 'incorrect' | 'low' | 'unsupported';
export type SpeechMode = 'success' | 'incorrect' | 'unsupported' | 'denied';
export type PatientCandidate = { text: string; confidence: number; source: 'mock' | 'model'; uncertain?: boolean; status: 'candidate' | 'low'; recognitionReview?: { sentence: BimSentence; clips: { alternatives: Prediction[]; error?: string }[] }; phraseReview?: { sentence: BimSentence; words: Prediction[] }; wordReview?: { sentence: BimSentence; words: Prediction[] } };

const make = (category: string, mockVideo: boolean, texts: string[]): Template[] => texts.map((text, index) => ({ id: `${category.toLowerCase().replaceAll(' ', '-')}-${index}`, text, category, mockVideo }));
export const templates: Template[] = [
  ...make('General consultation', true, ['What problem are you experiencing?', 'Where does it hurt?', 'When did it start?', 'How long have you felt this way?', 'Does it hurt here?', 'Is the pain getting worse?', 'Do you have any other symptoms?']),
  ...make('Medical history', true, ['Do you have any allergies?', 'Are you taking any medication?', 'Have you experienced this before?', 'Have you received treatment before?']),
  ...make('Examination instructions', true, ['Please sit here.', 'Please stand up.', 'Please take a deep breath.', 'Please open your mouth.', 'Please raise your arm.', 'Please relax.', 'Please sit here while I examine you.']),
  ...make('Communication assistance', true, ['Do you understand?', 'Can you repeat that?', 'Please sign again.', 'Please wait a moment.', 'I will explain again.', 'Do you need help?']),
  ...make('Conversation completion', false, ['The examination is complete.', 'Do you have any other questions?', 'Thank you.']),
  ...make('Scenario', true, ['How long have you been experiencing the headache?']),
];
export const introduction = 'Hi, this is SuaraTangan, the AI translator that will serve you today.';
export const initialQuestion = templates[0];
export const scenarioPatientReplies = ['I have a headache.', 'Two days.', 'I feel dizzy.', 'No, I am not taking any medication.', 'Please explain again.'];
export const scenarioDoctorReplies = ['How long have you been experiencing the headache?', 'Are you taking any medication?', 'Please sit here while I examine you.'];
