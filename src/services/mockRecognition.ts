import { scenarioPatientReplies, type PatientCandidate, type RecognitionMode } from '../mock';

/** UI-only response. Captured video is never inspected or retained. */
export async function recognizeMockSign(turn: number, mode: RecognitionMode): Promise<PatientCandidate | null> {
  await new Promise(resolve => window.setTimeout(resolve, 850));
  if (mode === 'unsupported') return null;
  return { text: mode === 'incorrect' ? 'I have stomach pain.' : scenarioPatientReplies[turn % scenarioPatientReplies.length], confidence: mode === 'low' ? 0.412 : mode === 'incorrect' ? 0.823 : 0.946, source: 'mock', status: mode === 'low' ? 'low' : 'candidate' };
}
