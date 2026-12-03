import { bimRequest } from './bimRecognition';
import { type PlaybackPlan } from '../../engine/text-to-bim/playback.mjs';
import { semanticVocabulary, translateSemantic, type SemanticAnalysis } from '../../engine/text-to-bim/semantics.mjs';

export type LanguageStatus = { configured: boolean; model: string };
export const languageStatus = () => bimRequest<LanguageStatus>('language/status', undefined, 'GET');

type Extraction = { status: string; analysis: SemanticAnalysis | null };
const pending = new Map<string, Promise<Extraction>>();

async function extractSemantics(text: string): Promise<Extraction> {
  const existing = pending.get(text);
  if (existing) return existing;
  const request = bimRequest<Extraction>('language/semantics', { text, vocabulary: semanticVocabulary() });
  pending.set(text, request);
  try {
    return await request;
  } finally {
    pending.delete(text);
  }
}

export function translateMessage(text: string, useIlmu: boolean): Promise<PlaybackPlan> {
  return translateSemantic(text.trim().normalize('NFKC'), useIlmu ? extractSemantics : undefined);
}
