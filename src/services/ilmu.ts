import { bimRequest } from './bimRecognition';
import { catalogue, selectInterpretation, translateLocal, type PlaybackPlan } from '../../engine/text-to-bim/playback.mjs';
import { selectComposition, translateComposed, type CompositionProposal } from '../../engine/text-to-bim/composition.mjs';
import { semanticVocabulary, translateSemantic, type SemanticAnalysis } from '../../engine/text-to-bim/semantics.mjs';

export type LanguageStatus = { configured: boolean; model: string };
export const languageStatus = () => bimRequest<LanguageStatus>('language/status', undefined, 'GET');

async function extractSemantics(text: string): Promise<{ status: string; analysis: SemanticAnalysis | null }> {
  return bimRequest('language/semantics', { text, vocabulary: semanticVocabulary() });
}

export async function translateMessage(text: string, useIlmu: boolean): Promise<PlaybackPlan> {
  // Local first: a recognized formula or composed draft must not be replaced,
  // and ambiguous constructions must be clarified before any model is called.
  const local = translateLocal(text);
  if (local.gloss.length) return local;
  const composed = translateComposed(text);
  if (composed.gloss.length) {
    if (!useIlmu) return composed;
    try {
      const proposal = await bimRequest<CompositionProposal>('language/compose', { text, draft: composed.gloss });
      if (proposal.status === 'composed') return selectComposition(text, proposal);
      return { ...composed, languageStatus: proposal.status };
    } catch { return { ...composed, languageStatus: 'unavailable' }; }
  }
  // The local rules cannot parse this message: ask ILMU for structured
  // semantics, then verify them locally against the manifest and grammar.
  if (useIlmu && local.status !== 'ambiguous') {
    try {
      const semantic = await translateSemantic(text, extractSemantics);
      if (semantic.matchSource === 'ilmu-semantics') return semantic;
      // ILMU failed or returned an unusable analysis: keep its status and
      // fall through to catalogue matching as the last fallback.
      if (semantic.languageStatus) {
        return matchCatalogue(text, { ...semantic, languageStatus: semantic.languageStatus });
      }
    } catch { /* fall through to catalogue matching */ }
  }
  if (!useIlmu || local.status === 'ambiguous') return composed;
  return matchCatalogue(text, composed);
}

async function matchCatalogue(text: string, fallback: PlaybackPlan): Promise<PlaybackPlan> {
  const result = await bimRequest<{ id: string | null; status: string }>('language/match', {
    text, candidates: catalogue.map(({ id, text, ms }) => ({ id, text, ms })),
  });
  if (!result.id) {
    if (result.status !== 'no_match') throw new Error(`ILMU ${result.status.replaceAll('_', ' ')}. Local matching remains available.`);
    return fallback;
  }
  return selectInterpretation(text, result.id);
}
