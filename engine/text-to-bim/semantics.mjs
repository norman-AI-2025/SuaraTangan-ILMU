import rules from './rules.json' with { type: 'json' };
import { assets, planPlayback, translateLocal } from './playback.mjs';
import { translateComposed } from './composition.mjs';

// Constrained semantic vocabulary: every concept ILMU may report maps to a
// manifest sign. Anything outside this vocabulary is an unsupported concept
// that blocks preview; it is never approximated to a nearest sign.
const availableGlosses = new Set(assets.map(asset => asset.gloss));
const normalizeKey = value => value.normalize('NFKC').toLowerCase().replace(/[-–\s]+/g, ' ').replace(/[.!]$/, '').trim();

const signs = new Map();
for (const asset of assets) {
  signs.set(normalizeKey(asset.en), asset.gloss);
  signs.set(normalizeKey(asset.gloss), asset.gloss);
  signs.set(normalizeKey(asset.gloss.replaceAll('-', ' ')), asset.gloss);
}
// Reserved manual question marker: the avatar signs QUESTION before any
// question content. The clip may not exist yet; it then reports as a missing
// asset and blocks playback exactly like any other unavailable sign.
signs.set('question', 'QUESTION');
for (const category of ['subject', 'owner', 'symptom', 'body', 'condition', 'feeling', 'severity', 'unit', 'time', 'medicine', 'action']) {
  for (const [word, gloss] of Object.entries(rules.lexicons[category])) {
    const parts = gloss.split(' ').filter(part => availableGlosses.has(part));
    if (parts.length) signs.set(normalizeKey(word), parts.length === 1 ? parts[0] : parts);
  }
}
for (const [word, gloss] of Object.entries({ 'x ray': 'SINAR-X', xray: 'SINAR-X', pills: 'PIL', tablets: 'PIL', temperature: 'DEMAM', coughing: 'BATUK' })) signs.set(normalizeKey(word), gloss);

const numberWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10 };

const validIntent = new Set(['statement', 'question', 'instruction']);
const validPolarity = new Set(['positive', 'negative']);
const validTense = new Set(['present', 'past', 'future']);
const subjectGlosses = { ...rules.lexicons.subject, ...rules.lexicons.owner, kita: 'KITA', kami: 'KAMI', we: 'KITA', us: 'KITA' };
const validSubjectGloss = new Set([...Object.values(subjectGlosses), 'KITA', 'KAMI']);
const validConnector = new Set(['and', 'because', null, undefined]);
const predicateGloss = { PERLU: 'PERLU', MAHU: 'MAHU', BOLEH: 'BOLEH', ADA: 'ADA', RASA: 'RASA', FAHAM: 'FAHAM', AMBIL: 'AMBIL', PERGI: 'PERGI' };
// Targeted detail vocabulary for the source checks: these words carry clinical
// meaning that a semantic analysis must never silently drop.
const negationWords = /\b(?:not|no|never|don't|dont|doesn't|didn't|cannot|can't|tidak|tak|bukan|jangan)\b/i;
const severityWords = [...Object.keys(rules.lexicons.severity), 'urgent', 'kemalangan', 'teruk', 'ringan', 'sederhana'];

/** 1-10 integer from digits or English/Malay number words; null otherwise. */
function quantityOf(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10) return value;
  if (typeof value === 'string') {
    const word = normalizeKey(value);
    if (/^[1-9]\d*$/.test(word)) return Number(word);
    if (numberWords[word] !== undefined) return numberWords[word];
  }
  return null;
}

/** Resolve one sign concept to manifest glosses, with quantity prefix. */
function conceptGloss(concept) {
  if (typeof concept === 'string') {
    const resolved = resolveSign(concept);
    return resolved ? { gloss: asGlossArray(resolved), missing: [] } : { gloss: [], missing: [`Sign "${concept}" is not available.`] };
  }
  if (!concept || typeof concept !== 'object') return { gloss: [], missing: ['Invalid sign concept.'] };
  const resolved = resolveSign(concept.sign);
  if (!resolved) return { gloss: [], missing: [concept.sign ? `Sign "${concept.sign}" is not available.` : 'A sign concept is missing.'] };
  if (concept.quantity !== undefined && concept.quantity !== null) {
    const quantity = quantityOf(concept.quantity);
    if (quantity === null) return { gloss: [], missing: [`Quantity "${concept.quantity}" is not supported (1-10 only).`] };
    return { gloss: [String(quantity), ...asGlossArray(resolved)], missing: [] };
  }
  return { gloss: asGlossArray(resolved), missing: [] };
}

function resolveSign(sign) {
  if (typeof sign !== 'string') return null;
  if (availableGlosses.has(sign)) return sign;
  return signs.get(normalizeKey(sign)) ?? null;
}

function resolveSubject(value) {
  if (typeof value !== 'string') return null;
  if (validSubjectGloss.has(value)) return value;
  const gloss = rules.lexicons.subject[value] ?? rules.lexicons.owner[value] ?? (subjectGlosses[normalizeKey(value)] ?? null);
  return gloss && validSubjectGloss.has(gloss) ? gloss : null;
}

function asGlossArray(resolved) {
  return Array.isArray(resolved) ? resolved : [resolved];
}

/**
 * Grammar construction: assemble the gloss sequence and non-manual markers
 * from verified semantic entities. Clause order follows the local BIM grammar
 * (subject, action, signs, purpose, negation, time), not word order.
 */
function constructGloss(analysis) {
  const gloss = [];
  const markers = [];
  const missing = [];
  const clauses = Array.isArray(analysis.clauses) ? analysis.clauses : [];
  if (!clauses.length) return { gloss: [], markers, missing: ['No complete clause was recognized.'] };
  if (clauses.length > 4) return { gloss: [], markers, missing: ['Use at most four short clauses.'] };
  let previousSubject = null;
  let todaySeen = false;
  for (const clause of clauses) {
    if (!clause || typeof clause !== 'object' || Array.isArray(clause)) return { gloss: [], markers, missing: ['Invalid clause in the semantic analysis.'] };
    const subject = clause.subject === null || clause.subject === undefined ? null
      : validSubjectGloss.has(clause.subject) ? clause.subject : resolveSubject(clause.subject);
    if (clause.subject !== null && clause.subject !== undefined && !subject) return { gloss: [], markers, missing: [`Subject "${clause.subject}" has no supported sign.`] };
    const action = clause.action === null || clause.action === undefined ? null : predicateGloss[clause.action] ?? null;
    if (clause.action && !action) return { gloss: [], markers, missing: [`Action "${clause.action}" has no supported sign.`] };
    if (!validConnector.has(clause.connector)) return { gloss: [], markers, missing: [`Connector "${clause.connector}" is not supported.`] };
    const signSet = Array.isArray(clause.signs) ? clause.signs : [];
    if (!signSet.length && !subject && !action) return { gloss: [], markers, missing: ['A clause needs at least a subject, action or sign.'] };
    const resolved = signSet.map(concept => conceptGloss(concept));
    if (resolved.some(item => item.missing.length)) return { gloss: [], markers, missing: resolved.flatMap(item => item.missing) };
    const connector = clause.connector === 'because' ? 'KERANA' : clause.connector === 'and' ? 'DAN' : null;
    if (gloss.length && connector) gloss.push(connector);
    // A repeated subject is elided: the second clause shares the same signer.
    if (subject && !(gloss.length && subject === previousSubject)) gloss.push(subject);
    previousSubject = subject;
    if (action) gloss.push(action);
    gloss.push(...resolved.flatMap(item => item.gloss));
    const purpose = clause.purpose === null || clause.purpose === undefined ? null : resolveSign(clause.purpose);
    if (clause.purpose && !purpose) return { gloss: [], markers, missing: [`Purpose "${clause.purpose}" has no supported sign.`] };
    if (purpose) gloss.push('UNTUK', ...asGlossArray(purpose));
    if (clause.negated) {
      gloss.push('TIDAK');
      markers.push({ kind: 'negation', cue: 'headshake', scope: 'clause' });
    }
    if (clause.time === 'today' || clause.time === 'HARI-INI') todaySeen = true;
    else if (clause.time) return { gloss: [], markers, missing: [`Time "${clause.time}" has no supported sign.`] };
  }
  // Time scopes the whole message: sign it once, after every clause.
  if (todaySeen) gloss.push('HARI-INI');
  // Question intent is carried manually: the QUESTION avatar sign is signed
  // first, before the clause content. Facial cues are review annotations only.
  const intent = validIntent.has(analysis.intent) ? analysis.intent : 'statement';
  if (intent === 'question') {
    gloss.unshift('QUESTION');
    markers.push({ kind: 'yes-no-question', cue: 'raised-eyebrows', scope: 'clause' });
  } else if (intent === 'instruction') {
    markers.push({ kind: 'instruction', cue: 'directive-expression', scope: 'clause' });
  }
  const polarity = validPolarity.has(analysis.polarity) ? analysis.polarity : 'positive';
  if (polarity === 'negative' && !markers.some(marker => marker.kind === 'negation')) {
    gloss.push('TIDAK');
    markers.push({ kind: 'negation', cue: 'headshake', scope: 'clause' });
  }
  if (polarity === 'negative' && !clauses.some(clause => clause.negated)) {
    missing.push('Negation scope could not be verified.');
  }
  const tense = validTense.has(analysis.tense) ? analysis.tense : 'present';
  if (tense !== 'present') missing.push(`Tense "${tense}" cannot be shown with available signs.`);
  return { gloss, markers, missing };
}

/**
 * Structured semantic validation layer: verify ILMU's semantic analysis
 * against the manifest vocabulary, grammar and clinical safeguards without
 * requiring exact wording. Hallucinated signs, dropped quantities, negation
 * and medical details block the whole sentence.
 */
export function interpretSemantics(source, analysis) {
  const base = { source, interpretation: typeof analysis?.meaning === 'string' && analysis.meaning.trim() ? analysis.meaning.trim() : source,
    formulaId: 'SEMANTIC', status: 'requires_validation', gloss: [], nonManualMarkers: [], issues: [], unsupportedVocabulary: [],
    matchSource: 'ilmu-semantics', requiresMeaningConfirmation: true };
  if (!analysis || typeof analysis !== 'object') return invalid(base, ['ILMU returned no semantic analysis.']);
  const reportMissing = Array.isArray(analysis.missing) ? analysis.missing.filter(item => typeof item === 'string' && item.trim()) : [];
  if (reportMissing.length) return invalid(base, reportMissing);
  const detail = sourceDetail(source, analysis);
  if (detail.length) return invalid(base, detail);
  const construct = constructGloss(analysis);
  if (construct.missing.length) return invalid(base, construct.missing);
  return planPlayback({ ...base, gloss: construct.gloss, nonManualMarkers: construct.markers, missingConcepts: [] });
}

/**
 * Source-vs-analysis clinical detail checks. Local parsing of the source
 * provides independent evidence; the model analysis must preserve every
 * quantity, the negation, the sentence type and all medical concepts, but is
 * free to reword everything else (synonyms, paraphrase, language).
 */
function sourceDetail(source, analysis) {
  if (typeof source !== 'string' || !source.trim()) return ['Enter a short message to translate.'];
  if (source.length > 2000) return ['Translate one short message at a time.'];
  const checks = [];
  const questions = [...source.matchAll(/[?؟]/g)].length;
  const analysisQuestion = analysis.intent === 'question';
  if (questions > 1) checks.push('Split the message: several questions need separate sentences.');
  else if (questions === 1 && !analysisQuestion) checks.push('The source is a question but the analysis is not; the question must be preserved.');
  else if (questions === 0 && analysisQuestion && !/^(?:do|does|did|is|are|can|apa|adakah|berapa|bila|mana|kenapa|awak)\b|\b(?:adakah)\b/i.test(source.trim())) {
    checks.push('The analysis reports a question, but the source wording does not support one.');
  }
  const sourceNegated = negationWords.test(source);
  const analysisNegated = analysis.polarity === 'negative' || (analysis.clauses ?? []).some(clause => clause && typeof clause === 'object' && clause.negated);
  if (sourceNegated && !analysisNegated) checks.push('The source contains negation, but the analysis does not.');
  if (!sourceNegated && analysisNegated) checks.push('The analysis negates a message that is not negated in the source.');
  const sourceNumbers = numbersIn(source);
  const analysisNumbers = numbersIn(JSON.stringify(analysis.clauses ?? []));
  const dropped = sourceNumbers.filter(number => !analysisNumbers.includes(number));
  if (dropped.length) checks.push(`The source quantities ${dropped.join(', ')} are missing from the analysis.`);
  for (const word of severityWords) {
    if (new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(source) && !severityInAnalysis(analysis)) {
      checks.push(`The source severity "${word}" has no supported sign and cannot be dropped.`);
      break;
    }
  }
  return checks;
}

function numbersIn(text) {
  if (typeof text !== 'string') return [];
  const found = [];
  for (const match of text.matchAll(/(?<![\w-])\d+(?![\w])/g)) if (Number(match[0]) <= 10) found.push(Number(match[0]));
  for (const [word, number] of Object.entries(numberWords)) {
    if (word === 'a' || word === 'an' || word === 'satu') continue;
    if (new RegExp(`\\b${word}\\b`, 'i').test(text)) found.push(number);
  }
  const lookalikes = { dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10 };
  for (const [word, number] of Object.entries(lookalikes)) if (new RegExp(`\\b${word}\\b`, 'i').test(text)) found.push(number);
  return found;
}

function severityInAnalysis(analysis) {
  for (const gloss of Object.values(rules.lexicons.severity)) {
    const available = gloss.split(' ').every(part => availableGlosses.has(part));
    if (available && JSON.stringify(analysis).includes(gloss)) return true;
  }
  return false;
}

function invalid(base, missingConcepts) {
  return planPlayback({ ...base, gloss: [], nonManualMarkers: [], missingConcepts: [...new Set(missingConcepts)] });
}

/**
 * Local semantic analysis, used as the offline fallback and as independent
 * evidence about the source. Reuses the existing local translators so local
 * behaviour is identical to the pre-semantic architecture.
 */
export function semanticsOfLocal(text) {
  const composed = translateComposed(text);
  if (composed.gloss.length) return localAnalysis(text, composed);
  const local = translateLocal(text);
  if (local.gloss.length) return localAnalysis(text, local);
  return null;
}

function localAnalysis(source, plan) {
  const markers = plan.nonManualMarkers ?? [];
  const isQuestion = markers.some(marker => /question/.test(marker.kind));
  const isNegated = markers.some(marker => /negation/.test(marker.kind));
  return { meaning: plan.interpretation ?? source, analysis: {
    intent: isQuestion ? 'question' : 'statement',
    polarity: isNegated ? 'negative' : 'positive',
    tense: 'present',
    clauses: [{ subject: null, action: null, signs: plan.gloss.map(sign => ({ sign })), negated: isNegated, connector: null, purpose: null, time: null }],
  }, gloss: plan.gloss, matchSource: plan.matchSource, plan };
}

/** Best local plan: predefined phrases and local translations, unchanged order. */
export function translateSemanticLocal(text) {
  const local = translateLocal(text);
  if (local.gloss.length) return local;
  const composed = translateComposed(text);
  if (composed.gloss.length) return composed;
  return { ...composed, matchSource: 'local', languageStatus: undefined };
}

/**
 * Full semantic translate: local first (identical to the previous behaviour,
 * including missing-asset reporting), then ILMU semantic extraction for input
 * the local rules cannot parse. ILMU analyses are verified by
 * interpretSemantics; extraction failures fall back to the local draft.
 */
export async function translateSemantic(text, extract) {
  const local = translateSemanticLocal(text);
  if (local.gloss.length || local.status === 'ambiguous') return local;
  if (typeof extract !== 'function') return local;
  try {
    const response = await extract(text);
    if (response && response.status === 'analyzed') return interpretSemantics(text, response.analysis);
    return { ...local, languageStatus: response?.status ?? 'provider_unavailable' };
  } catch {
    return { ...local, languageStatus: 'unavailable' };
  }
}

/** The constrained vocabulary ILMU receives: signs, subjects, actions, grammar. */
export function semanticVocabulary() {
  return {
    signs: [{ id: 'QUESTION', meaning: 'question marker (signs first)' }, ...assets.map(({ gloss, en }) => ({ id: gloss, meaning: en }))],
    subjects: [...validSubjectGloss],
    actions: Object.keys(predicateGloss),
    connectors: ['and', 'because'],
    quantities: ['1-10 or English/Malay number words'],
    note: 'Every sign ID must come from signs. Unsupported concepts must be listed in missing.',
  };
}
