import type { PlaybackPlan } from './playback.mjs';
export type CompositionProposal = { gloss: string[]; meaning: string; missing: string[]; status: string };
export function translateComposed(text: string): PlaybackPlan;
export function selectComposition(text: string, proposal: CompositionProposal): PlaybackPlan;
