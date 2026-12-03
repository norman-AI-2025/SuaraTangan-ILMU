import type { Translation } from './index.mjs';
export type Avatar = { gloss: string; file: string; en: string; validation: string };
export type PlaybackPlan = Translation & {
  clips: Avatar[]; missingAssets: string[]; missingMarkers: Translation['nonManualMarkers'];
  translationStatus: "SUPPORTED" | "REVIEW_REQUIRED" | "UNSUPPORTED"; reviewReasons: string[]; timeApproximation?: string;
  prototypePreviewAvailable: boolean; readyForPlayback: false; validation: string;
  interpretation: string; matchSource: string; requiresMeaningConfirmation?: boolean;
  missingConcepts?: string[]; languageStatus?: string;
  originalWordingUsed?: boolean;
};
export const assets: Avatar[];
export const catalogue: { id: string; text: string; ms: string; result: Translation }[];
export function translateLocal(text: string): PlaybackPlan;
export function planPlayback(result: Translation, options?: { addQuestionPrefix?: boolean }): PlaybackPlan;
export function selectInterpretation(text: string, id: string): PlaybackPlan;
