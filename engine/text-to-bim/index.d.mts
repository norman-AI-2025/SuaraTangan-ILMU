export type Translation = {
  source: string; status: string; formulaId: string | null; gloss: string[];
  nonManualMarkers: { kind: string; cue: string; scope: string }[];
  issues: { code: string; message: string }[]; unsupportedVocabulary: string[];
};
export function translate(text: string): Translation;
export function createTranslator(rules?: unknown): typeof translate;
