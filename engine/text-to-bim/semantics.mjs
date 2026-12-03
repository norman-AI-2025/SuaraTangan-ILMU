import { vocabulary, normalizeMeaning } from './vocabulary.mjs';
import { matchMeaning } from './meaning.mjs';
import { sourceTime, normalizeTime, timeGloss, isLastNight } from './time.mjs';
import rules from './rules.json' with { type: 'json' };
import { assets, planPlayback, translateLocal } from './playback.mjs';
import { predicates, translateComposed } from './composition.mjs';

// Constrained semantic vocabulary: every concept ILMU may report maps to a
// manifest sign. Anything outside this vocabulary is an unsupported concept
// that blocks preview; it is never approximated to a nearest sign.
const availableGlosses = new Set(assets.map(asset => asset.gloss));
const normalizeKey = value => value.normalize('NFKC').toLowerCase().replace(/[-–\s]+/g, ' ').replace(/[.!]$/, '').trim();

const signs = new Map();
const explicitGlosses = new Map(assets.map(asset => [normalizeKey(asset.gloss), asset.gloss]));
explicitGlosses.set("soalan", "QUESTION");
for (const asset of assets) {
  signs.set(normalizeKey(asset.en), asset.gloss);
  signs.set(normalizeKey(asset.gloss), asset.gloss);
  signs.set(normalizeKey(asset.gloss.replaceAll('-', ' ')), asset.gloss);
}
const numberWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10 };

const validIntent = new Set(['statement', 'question', 'instruction']);
const validPolarity = new Set(['positive', 'negative']);
const validTense = new Set(['present', 'past', 'future']);
const subjectGlosses = { ...rules.lexicons.subject, ...rules.lexicons.owner, kita: 'KITA', kami: 'KAMI', we: 'KITA', us: 'KITA' };
const validSubjectGloss = new Set(Object.values(subjectGlosses).filter(gloss => availableGlosses.has(gloss)));
const validConnector = new Set(['and', 'because', null, undefined]);
const actionGlosses = new Set([...Object.values(predicates), ...vocabulary.filter(entry => entry.category === 'action').map(entry => entry.gloss)]);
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
    const resolved = availableGlosses.has(concept) && concept !== 'QUESTION' ? concept : null;
    return resolved ? { gloss: asGlossArray(resolved), missing: [] } : { gloss: [], missing: [`Sign "${concept}" is not available.`] };
  }
  if (!concept || typeof concept !== 'object') return { gloss: [], missing: ['Invalid sign concept.'] };
  const resolved = availableGlosses.has(concept.sign) && concept.sign !== 'QUESTION' ? concept.sign : null;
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
  let anchoredPast = false;
  for (const clause of clauses) {
    if (!clause || typeof clause !== 'object' || Array.isArray(clause)) return { gloss: [], markers, missing: ['Invalid clause in the semantic analysis.'] };
    const subject = clause.subject === null || clause.subject === undefined ? null
      : validSubjectGloss.has(clause.subject) ? clause.subject : resolveSubject(clause.subject);
    if (clause.subject !== null && clause.subject !== undefined && !subject) return { gloss: [], markers, missing: [`Subject "${clause.subject}" has no supported sign.`] };
    const action = actionGlosses.has(clause.action) ? clause.action : null;
    if (clause.action && !action) return { gloss: [], markers, missing: [`Action "${clause.action}" has no supported sign.`] };
    if (!validConnector.has(clause.connector)) return { gloss: [], markers, missing: [`Connector "${clause.connector}" is not supported.`] };
    const signSet = clause.signs;
    const resolved = signSet.map(concept => conceptGloss(concept));
    if (resolved.some(item => item.missing.length)) return { gloss: [], markers, missing: resolved.flatMap(item => item.missing) };
    const clauseContent = resolved.flatMap(item => item.gloss);
    if (!clauseContent.length && !subject && !action) {
      return { gloss: [], markers, missing: ['A clause needs at least a subject, action or sign.'] };
    }
    const connector = clause.connector === 'because' ? 'KERANA' : clause.connector === 'and' ? 'DAN' : null;
    if (gloss.length && connector) gloss.push(connector);
    if (clause.purpose && !availableGlosses.has(clause.purpose)) return { gloss: [], markers, missing: ['Purpose sign is not available.'] };
    const time = normalizeTime(clause.time);
    if (time?.value === 'yesterday' || time?.value === 'last-night') anchoredPast = true;
    if (time?.relation !== 'at') gloss.push(...timeGloss(time));
    // Omit a repeated subject only where an explicit connector links clauses.
    if (subject && !(connector && subject === previousSubject)) gloss.push(subject);
    previousSubject = subject;
    if (action) gloss.push(action);
    gloss.push(...clauseContent);
    const purpose = clause.purpose === null || clause.purpose === undefined ? null : resolveSign(clause.purpose);
    if (clause.purpose && !purpose) return { gloss: [], markers, missing: [`Purpose "${clause.purpose}" has no supported sign.`] };
    if (purpose) gloss.push('UNTUK', ...asGlossArray(purpose));
    if (clause.negated) {
      gloss.push('TIDAK');
      markers.push({ kind: 'negation', cue: 'headshake', scope: 'clause' });
    }
    if (time?.relation === 'at') gloss.push(...timeGloss(time));
  }
  // A lexical interrogative may express the question; a generic noun cannot.
  const intent = validIntent.has(analysis.intent) ? analysis.intent : 'statement';
  if (intent === 'question') {
    const questionSign = gloss.find(sign => ['MANA', 'BILA', 'BERAPA'].includes(sign));
    markers.push({ kind: ({ MANA: 'where-question', BILA: 'when-question', BERAPA: 'quantity-question' })[questionSign] ?? 'yes-no-question',
      cue: questionSign ? 'interrogative-expression' : 'raised-eyebrows', scope: 'clause' });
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
  // A since/sejak onset state continues to now: reporting it as past is the
  // model's reasonable reading, and the onset construction carries the time.
  if (tense !== 'present' && !(tense === 'past' && anchoredPast)) missing.push(`Tense "${tense}" cannot be shown with available signs.`);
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
  if (!analysis || !validIntent.has(analysis.intent) || !validPolarity.has(analysis.polarity)
    || !validTense.has(analysis.tense) || typeof analysis.meaning !== 'string' || !analysis.meaning.trim()
    || !Array.isArray(analysis.missing) || !analysis.missing.every(item => typeof item === 'string')
    || !Array.isArray(analysis.clauses) || !analysis.clauses.every(clause =>
      clause && Array.isArray(clause.signs) && typeof clause.negated === 'boolean')) {
    return invalid(base, ['ILMU returned an invalid semantic analysis.']);
  }
  const reportMissing = Array.isArray(analysis.missing) ? analysis.missing.filter(item => typeof item === 'string' && item.trim()) : [];
  if (reportMissing.length) return invalid(base, reportMissing);
  const detail = sourceDetail(source, analysis);
  if (detail.length) return invalid(base, detail);
  const construct = constructGloss(analysis);
  if (construct.missing.length) return invalid(base, construct.missing);
  const guard = verifyCriticalDetails(source, construct.gloss);
  if (guard.length) return invalid(base, guard);
  const local = translateSemanticLocal(source);
  const verified = local.prototypePreviewAvailable
    && local.gloss.filter(sign => sign !== 'QUESTION').join('|') === construct.gloss.join('|');
  return planPlayback({ ...base, gloss: construct.gloss, nonManualMarkers: construct.markers, missingConcepts: [],
    reviewReasons: verified ? [] : ['ILMU’s interpretation could not be verified for playback. Edit or clarify your message.'] });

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
  const questionLead = /^(?:(?:do|does|did|have|has|is|are|can|could|will|would) (?:you|i|we|they|he|she|it)\b|(?:when|where|how|what|which|since when|adakah|bila|mana|berapa|apa)\b)/i.test(source.trim());
  if (questions > 1) checks.push('Split the message: several questions need separate sentences.');
  else if ((questions === 1 || questionLead) && !analysisQuestion) checks.push('The source is a question but the analysis is not; the question must be preserved.');
  else if (questions === 0 && !questionLead && analysisQuestion) {
    checks.push('The analysis reports a question, but the source wording does not support one.');
  }
  const sourceNegated = negationWords.test(source);
  const analysisNegated = analysis.polarity === 'negative' || (analysis.clauses ?? []).some(clause => clause && typeof clause === 'object' && clause.negated);
  if (sourceNegated && !analysisNegated) checks.push('The source contains negation, but the analysis does not.');
  if (!sourceNegated && analysisNegated) checks.push('The analysis negates a message that is not negated in the source.');
  const sourceNumbers = numbersIn(source);
  const analysisNumbers = numbersIn(JSON.stringify(analysis.clauses ?? []));
  const dropped = sourceNumbers.filter(number => !analysisNumbers.includes(number));
  if (analysisNumbers.some(number => !sourceNumbers.includes(number))) checks.push('The analysis added or changed a quantity.');
  if (dropped.length) checks.push(`The source quantities ${dropped.join(', ')} are missing from the analysis.`);
  for (const word of severityWords) {
    if (new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(source) && !severityInAnalysis(analysis)) {
      checks.push(`The source severity "${word}" has no supported sign and cannot be dropped.`);
      break;
    }
  }
  checks.push(...timeDetail(source, analysis));
  return checks;
}

function verifyCriticalDetails(source, gloss) {
  const text = normalizeMeaning(source);
  const checks = [
    [/\b(?:left|kiri)\b/, 'KIRI', 'left side'],
    [/\b(?:right|kanan)\b/, 'KANAN', 'right side'],
    [/\b(?:before|sebelum)\b/, 'SEBELUM', 'before'],
    [/\b(?:after|selepas)\b/, 'SELEPAS', 'after'],
    [/\b(?:mild|ringan)\b/, 'SEDIKIT-DEGREE', 'mild severity'],
  ];
  const failures = checks.flatMap(([pattern, sign, label]) => pattern.test(text) !== gloss.includes(sign)
    ? [`The ${label} detail was changed or omitted.`] : []);
  if (/\b(?:mg|mcg|ml|milligrams?|milliliters?|dose|dosage|dos|twice daily)\b|\d[.,]\d/.test(text)) {
    failures.push('Medication dosage, frequency or fractional quantities are not supported.');
  }
  if (/\b(?:last night|malam semalam|malam tadi)\b/.test(text)) failures.push('No clip preserves the nighttime detail.');
  if (/\b(?:remain seated|stay seated|continue sitting|terus duduk|kekal duduk)\b/.test(text)) failures.push('No supported construction preserves the instruction to remain seated.');
  if (/\b(?:or|atau)\b/.test(text)) failures.push('No supported alternative-choice construction preserves both options.');
  return failures;
}

function timeDetail(source, analysis) {
  const clauses = analysis.clauses ?? [];
  const reported = clauses.map(clause => normalizeTime(clause?.time));
  const boundary = clauses.length > 1
    ? /[.!?؟]+\s*|,?\s+\b(?:and|dan|because|kerana)\b\s+/i
    : /[.!?؟]+\s*|,?\s+\b(?:because|kerana)\b\s+|,?\s+(?:and|dan)\s+(?=(?:i|you|he|she|we|saya|awak|dia|kita|kami)\b)/i;
  const segments = source.trim().split(boundary).filter(Boolean);
  const expected = segments.map(sourceTime);
  if (expected.includes(false) || reported.includes(false)) {
    return ['This time expression needs clarification or is outside the supported range.'];
  }
  if (clauses.some(clause => (clause?.signs ?? []).some(concept =>
    asGlossArray(resolveSign(typeof concept === 'string' ? concept : concept?.sign))
      .some(sign => ['SEJAK', 'SEMALAM', 'HARI-INI', 'SEKARANG'].includes(sign))))) {
    return ['Time must be specified in the time field of the clause it describes.'];
  }
  if (expected.some(Boolean) || reported.some(Boolean)) {
    if (JSON.stringify(expected) !== JSON.stringify(reported)) {
      return ['The analysis must preserve the source time, its relationship, and the clause it describes.'];
    }
  }
  return [];
}

function numbersIn(text) {
  if (typeof text !== 'string') return [];
  const found = [];
  for (const match of text.matchAll(/(?<![\w-])\d+(?![\w])/g)) found.push(Number(match[0]));
  for (const [word, number] of Object.entries(numberWords)) {
    if (word === 'a' || word === 'an') continue;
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
  const matched = matchMeaning(text);
  if (matched) return planPlayback({
    source: text, interpretation: text, formulaId: 'LOCAL-SEMANTIC', status: 'requires_validation',
    matchSource: 'local-semantics', gloss: matched.gloss, unsupportedVocabulary: [], issues: [],
    nonManualMarkers: matched.kind ? [{ kind: matched.kind, cue: 'interrogative-expression', scope: 'clause' }] : [],
  });
  if (local.gloss.length) return local;
  const composed = translateComposed(text);
  if (composed.gloss.length) return composed;
  const textKey = normalizeMeaning(text);
  const gap = /\b(?:left or right|kiri atau kanan)\b/.test(textKey) ? 'An alternative-choice question must preserve both sides and the choice.'
    : /\b(?:scale|one to ten|1 to 10)\b/.test(textKey) ? 'No supported pain-scale construction preserves the severity question and range.'
    : /^(?:have you|did you) .*\b(?:medicine|medication)\b/.test(textKey) ? 'The clips do not reliably convey a completed-medication question.'
    : null;
  return { ...composed, ...(gap ? { missingConcepts: [gap] } : {}), matchSource: 'local', languageStatus: undefined };
}

/**
 * Full semantic translate: local first (identical to the previous behaviour,
 * including missing-asset reporting), then ILMU semantic extraction for input
 * the local rules cannot parse. ILMU analyses are verified by
 * interpretSemantics; extraction failures fall back to the local draft.
 */
export async function translateSemantic(text, extract) {
  const local = translateSemanticLocal(text);
  if (local.prototypePreviewAvailable) return local;
  const explicit = translateGlossSequence(text);
  if (explicit.prototypePreviewAvailable) return explicit;
  if (typeof extract !== 'function') return local;
  try {
    const response = await extract(text);
    if (response?.status === 'analyzed') {
      const candidate = interpretSemantics(text, response.analysis);
      if (candidate.translationStatus === 'REVIEW_REQUIRED' && !local.missingAssets.length
        && !/\b(?:maybe|perhaps|possibly|might|mungkin|barangkali)\b/i.test(text)) {
        const draft = translateSemanticLocal(candidate.interpretation);
        // Check that the draft actually renders as proposed. The user must
        // still confirm that it preserves the original meaning.
        if (draft.prototypePreviewAvailable && draft.gloss.join('|') === candidate.gloss.join('|')
          && !sourceDetail(candidate.interpretation, response.analysis).length) {
          return { ...draft, source: text, interpretation: candidate.interpretation,
            matchSource: 'ilmu-draft', requiresMeaningConfirmation: true };
        }
      }
      if (candidate.gloss.length || !local.gloss.length || response.analysis?.missing?.length) return candidate;
      return { ...local, languageStatus: 'invalid_response' };
    }
    return { ...local, languageStatus: response?.status ?? 'provider_unavailable' };
  } catch {
    return { ...local, languageStatus: 'unavailable' };
  }
}

/**
 * Gloss-sequence input: typing the signs themselves (e.g. "SAYA DEMAM")
 * plays those clips directly. Only input that reads as gloss notation
 * matches — uppercase or hyphenated sign tokens, and digit quantities —
 * so lowercase English/Malay sentences fall through to the normal paths.
 * Every token must resolve to a manifest gloss; unknown tokens block with
 * a named message.
 */
export function translateGlossSequence(text) {
  const base = { source: text, interpretation: text, formulaId: 'GLOSS-INPUT', status: 'requires_validation',
    gloss: [], nonManualMarkers: [], issues: [], unsupportedVocabulary: [], matchSource: 'local-gloss',
    requiresMeaningConfirmation: true };
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['Enter a short gloss sequence.'] });
  const raw = text.trim();
  // Gloss notation is uppercase (or hyphenated) sign tokens and digits:
  // "SAYA DEMAM", "MALAM SEMALAM SEJAK SAYA BATUK", "2 PIL". Lowercase
  // English/Malay sentences fall through to the sentence paths.
  if (!/^[A-Z0-9][A-Z0-9\s-]*$/.test(raw)) {
    return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['Not gloss notation: use uppercase signs, e.g. SAYA DEMAM.'] });
  }
  const input = normalizeKey(text);
  if (isLastNight(input)) return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['No clip preserves the nighttime detail.'] });
  const tokens = input.split(/\s+/);
  if (tokens.length < 1 || tokens.length > 16) return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['Use between 1 and 16 signs.'] });
  const gloss = [];
  const unknown = [];
  // Longest-first consumption so multi-sign glosses (SAKIT KEPALA) and
  // approximated phrases (MALAM SEMALAM → SEMALAM) resolve as units.
  for (let index = 0; index < tokens.length;) {
    let resolved = null;
    let consumed = 0;
    for (let length = Math.min(4, tokens.length - index); length >= 1; length--) {
      const phrase = tokens.slice(index, index + length).join(' ');
      const candidate = explicitGlosses.get(phrase) ?? (length === 1 ? resolveNumber(phrase) : null);
      if (candidate) { resolved = candidate; consumed = length; break; }
    }
    if (resolved) { gloss.push(...asGlossArray(resolved)); index += consumed; }
    else { unknown.push(tokens[index].toUpperCase()); index += 1; }
  }
  if (unknown.length) return planPlayback({ ...base, status: 'unsupported', missingConcepts: [`Not available as signs: ${unknown.join(', ')}.`] });
  return planPlayback({ ...base, gloss, interpretation: text.trim() });
}

function resolveNumber(token) {
  if (!['a', 'an'].includes(token) && numberWords[token] !== undefined) return String(numberWords[token]);
  if (/^[1-9]$/.test(token)) return token;
  return null;
}

/** The constrained vocabulary ILMU receives: signs, subjects, actions, grammar. */
export function semanticVocabulary() {
  return {
    signs: vocabulary.map(({ file, validation, ...entry }) => ({ ...entry, id: entry.gloss, meaning: entry.en })),
    constructions: ['subject/action/object', 'and/because clauses', 'clause-scoped negation', 'purpose',
      'question intent with MANA (where), BILA (when), BERAPA (quantity); no universal QUESTION prefix'],
    subjects: [...validSubjectGloss],
    actions: [...actionGlosses],
    connectors: ['and', 'because'],
    quantities: ['1-10 or English/Malay number words'],
    note: 'Every sign ID must come from signs. Unsupported concepts must be listed in missing.',
  };
}
