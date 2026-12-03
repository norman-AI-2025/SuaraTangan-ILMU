import manifest from './avatar-manifest.json' with { type: 'json' };
import rules from './rules.json' with { type: 'json' };
import { vocabulary } from './vocabulary.mjs';
import { translate } from './index.mjs';
import { conceptFor } from './meaning.mjs';

export const assets = vocabulary;
const byGloss = new Map(assets.map(asset => [asset.gloss, asset]));
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[.!]$/, '').replace(/[-\s]+/g, ' ').trim();

/** Exact names only: SAKIT is deliberately not aliased to KESAKITAN. */
export function planPlayback(result, { addQuestionPrefix = true } = {}) {
  const interrogative = result.nonManualMarkers.some(marker => /question/.test(marker.kind));
  const content = interrogative && addQuestionPrefix
    ? result.gloss.filter(sign => sign !== 'QUESTION') : result.gloss;
  const gloss = interrogative && addQuestionPrefix && content.length ? ['QUESTION', ...content] : content;
  const missingAssets = [...new Set(gloss.filter(sign => !byGloss.has(sign)))];
  const clips = gloss.map(sign => byGloss.get(sign)).filter(Boolean);
  const reviewReasons = [...(result.reviewReasons ?? [])];
  const unsupported = missingAssets.length > 0 || (result.missingConcepts ?? []).length > 0;
  const translationStatus = unsupported ? 'UNSUPPORTED'
    : reviewReasons.length || result.status === 'ambiguous' ? 'REVIEW_REQUIRED'
    : gloss.length ? 'SUPPORTED' : 'UNSUPPORTED';
  return { ...result, gloss, clips, missingAssets, missingMarkers: [], reviewReasons, translationStatus,
    prototypePreviewAvailable: translationStatus === 'SUPPORTED',
    readyForPlayback: false, validation: manifest.validation };
}

// A finite catalogue allows ILMU to select a local interpretation, never invent glosses.
const entries = [];
function add(text, ms, result) {
  const plan = planPlayback(result);
  if (!plan.prototypePreviewAvailable) return;
  const key = result.formulaId + ':' + result.gloss.join('|');
  if (entries.some(entry => entry.id === key)) return;
  entries.push({ id: key, text, ms, result });
}
for (const asset of assets) {
  add(asset.en, asset.gloss.replaceAll('-', ' '), {
    source: asset.en, formulaId: 'LEXICON', status: 'requires_validation', gloss: [asset.gloss],
    nonManualMarkers: [], issues: [], unsupportedVocabulary: [],
  });
}
for (const [symptom, gloss] of Object.entries(rules.lexicons.symptom)) {
  const text = `I have ${symptom}.`;
  add(text, `Saya ${gloss.toLowerCase().replaceAll('-', ' ')}.`, translate(text));
}
for (const [feeling, gloss] of Object.entries(rules.lexicons.feeling)) {
  const text = `I feel ${feeling}.`;
  add(text, `Saya berasa ${gloss.toLowerCase()}.`, translate(text));
}
for (const body of Object.keys(rules.lexicons.body)) for (const [condition, gloss] of Object.entries(rules.lexicons.condition)) {
  const text = `My ${body} is ${condition}.`;
  add(text, `Saya ${rules.lexicons.body[body].toLowerCase()} ${gloss.toLowerCase()}.`, translate(text));
}
export const catalogue = entries;

export function translateLocal(text) {
  const candidate = catalogue.filter(entry => [entry.text, entry.ms, ...(entry.result.gloss.length === 1 ? [entry.result.gloss[0].replaceAll('-', ' ')] : [])]
    .some(value => normalize(value) === normalize(text)));
  if (candidate.length === 1) return planPlayback({ ...candidate[0].result, source: text, interpretation: candidate[0].text, matchSource: 'local' });
  const result = translate(text);
  if (!result.gloss.length && result.status === 'unsupported' && !/[?؟]/.test(text)) {
    const sign = conceptFor(text.trim().replace(/[.!]$/, ''));
    if (sign) return planPlayback({ ...result, formulaId: 'LEXICON', status: 'requires_validation',
      gloss: [sign], issues: [], unsupportedVocabulary: [], interpretation: text, matchSource: 'local' });
  }
  return planPlayback({ ...result, interpretation: text, matchSource: 'local' });
}

export function selectInterpretation(text, id) {
  const candidate = catalogue.find(entry => entry.id === id);
  if (!candidate) throw new Error('ILMU returned an unknown interpretation.');
  // These details cannot be represented by this limited paraphrase catalogue.
  // Do not let a model silently simplify them to a symptom statement.
  if (/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh|not|no|never|don't|doesn't|tidak|tak|bukan|jangan|maybe|mungkin|or|atau|and|dan|but|tetapi|for|selama|since|sejak|yesterday|semalam|today|hari|when|bila|where|mana|how|berapa|why|kenapa|do|does|adakah|ke|you|your|awak|anda|dia|he|she)\b|\?/i.test(text)) {
    throw new Error('This wording contains details or intent that require an exact local formula. Please clarify without dropping those details.');
  }
  // Independent evidence, not model-reported used IDs, establishes the supported
  // meaning. Unknown modifiers, body sites, times, tenses and extra clauses fail.
  // Expanding this vocabulary is an explicit local rule change.
  const symptomEvidence = {
    ...rules.lexicons.symptom,
    temperature: 'DEMAM', 'a temperature': 'DEMAM', coughing: 'BATUK',
    demam: 'DEMAM', batuk: 'BATUK', asma: 'ASMA', 'sakit kepala': 'SAKIT-KEPALA',
    'sakit perut': 'SAKIT-PERUT', 'sakit tekak': 'SAKIT-TEKAK', selesema: 'SELESEMA',
  };
  const feelingEvidence = { ...rules.lexicons.feeling, penat: 'PENAT', lemah: 'LEMAH' };
  const input = text.normalize('NFKC').toLowerCase().replace(/[.!]$/, '').replace(/\s+/g, ' ').trim();
  const symptom = input.match(/^(?:i (?:have got|am experiencing|am suffering from|am running)|saya (?:mengalami|ada|mempunyai)|aku (?:ada|mengalami)) (.+)$/);
  const feeling = input.match(/^(?:i am feeling|saya (?:rasa|berasa)|aku rasa) (.+)$/);
  const expected = symptom && symptomEvidence[symptom[1]] ? ['SAYA', symptomEvidence[symptom[1]]]
    : feeling && feelingEvidence[feeling[1]] ? ['SAYA', feelingEvidence[feeling[1]]] : null;
  if (!expected || JSON.stringify(candidate.result.gloss) !== JSON.stringify(expected)) {
    throw new Error('The ILMU suggestion cannot be verified against the local meaning rules. Rephrase or choose a supported message.');
  }
  return planPlayback({ ...candidate.result, source: text, interpretation: candidate.text, matchSource: 'ilmu', requiresMeaningConfirmation: true });
}
