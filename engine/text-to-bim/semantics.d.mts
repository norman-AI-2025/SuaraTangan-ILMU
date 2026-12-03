import type { PlaybackPlan } from './playback.mjs';
import type { Translation } from './index.mjs';

export type SemanticSignConcept = { sign: string; quantity?: string | number | null };
type TimeAnchor = 'today' | 'yesterday' | 'last-night' | 'now';
type SemanticTime = TimeAnchor | { relation: 'at' | 'since'; value: TimeAnchor }
  | { relation: 'duration'; quantity: number; unit: 'MINIT' | 'JAM' | 'HARI' | 'MINGGU' | 'BULAN' };
export type SemanticClause = {
  subject: string | null; action: string | null; signs: SemanticSignConcept[];
  negated: boolean; connector: 'and' | 'because' | null; purpose: string | null; time: SemanticTime | null;
};
export type SemanticAnalysis = {
  meaning: string; intent: 'statement' | 'question' | 'instruction';
  polarity: 'positive' | 'negative'; tense: 'present' | 'past' | 'future';
  clauses: SemanticClause[]; missing: string[];
};
export type SemanticVocabulary = {
  signs: { id: string; meaning: string }[]; subjects: string[]; actions: string[];
  connectors: string[]; quantities: string[]; note: string;
};
export type Extractor = (text: string) => Promise<{ status: string; analysis: SemanticAnalysis | null }>;

export function interpretSemantics(source: string, analysis: SemanticAnalysis): PlaybackPlan;
export function semanticsOfLocal(text: string): { meaning: string; analysis: SemanticAnalysis; gloss: string[]; matchSource: string; plan: PlaybackPlan } | null;
export function translateSemanticLocal(text: string): PlaybackPlan;
export function translateSemantic(text: string, extract?: Extractor): Promise<PlaybackPlan>;
export function translateGlossSequence(text: string): PlaybackPlan;
export function semanticVocabulary(): SemanticVocabulary;
