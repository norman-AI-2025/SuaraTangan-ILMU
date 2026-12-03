import rules from './rules.json' with { type: 'json' };
import { assets, planPlayback, translateLocal } from './playback.mjs';
import { conceptFor } from './meaning.mjs';

const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[’]/g, "'").replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim();
export const subjects = { i: 'SAYA', saya: 'SAYA', aku: 'SAYA', you: 'AWAK', awak: 'AWAK', anda: 'AWAK', he: 'DIA', she: 'DIA', dia: 'DIA', we: 'KITA', kami: 'KAMI', kita: 'KITA', doctor: 'DOKTOR', 'the doctor': 'DOKTOR', doktor: 'DOKTOR', nurse: 'JURURAWAT', 'the nurse': 'JURURAWAT', jururawat: 'JURURAWAT', 'the patient': 'PESAKIT', pesakit: 'PESAKIT' };
export const predicates = {
  'need': 'PERLU', 'needs': 'PERLU', 'require': 'PERLU', 'requires': 'PERLU', perlu: 'PERLU', memerlukan: 'PERLU',
  'want': 'MAHU', 'wants': 'MAHU', 'would like': 'MAHU', mahu: 'MAHU', nak: 'MAHU', ingin: 'MAHU',
  'can': 'BOLEH', 'am able to': 'BOLEH', boleh: 'BOLEH',
  'have': 'ADA', 'has': 'ADA', 'have got': 'ADA', ada: 'ADA', mempunyai: 'ADA', mengalami: 'ADA', 'am experiencing': 'ADA',
  'feel': 'RASA', 'am feeling': 'RASA', rasa: 'RASA', berasa: 'RASA',
  'understand': 'FAHAM', memahami: 'FAHAM', faham: 'FAHAM',
  'take': 'AMBIL', mengambil: 'AMBIL', ambil: 'AMBIL',
  'go to': 'PERGI', 'go': 'PERGI', pergi: 'PERGI',
};
const nonEntities = new Set(['SAYA', 'ADA', 'AMBIL', 'BOLEH', 'DAN', 'FAHAM', 'HARI-INI', 'KERANA', 'MAHU', 'PERGI', 'PERLU', 'RASA', 'TIDAK', 'TOLONG', 'UNTUK', 'YA', 'HELLO-AWAK-SAKIT-APA']);
const entities = new Map();
for (const asset of assets) if (!nonEntities.has(asset.gloss) && !/^\d+$/.test(asset.gloss)) {
  entities.set(normalize(asset.en), [asset.gloss]);
  entities.set(normalize(asset.gloss), [asset.gloss]);
}
for (const category of ['body', 'symptom', 'feeling', 'condition', 'medicine']) {
  for (const [word, gloss] of Object.entries(rules.lexicons[category])) {
    if (!entities.has(normalize(word))) entities.set(normalize(word), gloss.split(' '));
  }
}
// Explicit phrase aliases retain the actual clip meaning; no nearest-word lookup.
for (const [word, gloss] of Object.entries({ 'x ray': 'SINAR-X', 'xray': 'SINAR-X', pills: 'PIL', tablets: 'PIL', 'a temperature': 'DEMAM', temperature: 'DEMAM', coughing: 'BATUK' })) entities.set(word, [gloss]);
const numbers = { ...rules.lexicons.quantity, satu: '1', dua: '2', tiga: '3', empat: '4', lima: '5', enam: '6', tujuh: '7', lapan: '8', sembilan: '9', sepuluh: '10' };

function entitySigns(value) {
  const sign = conceptFor(value);
  if (sign && entities.has(normalize(sign))) return [sign];
  return entities.get(value);
}

function entity(value) {
  if (/^(?:a|an) (?:pill|tablet)$/.test(value)) return ['1', 'PIL'];
  const raw = value.replace(/^(?:the|a|an) /, '');
  const direct = entitySigns(value) ?? entitySigns(raw);
  if (direct) return direct;
  const quantity = raw.match(/^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh) (.+)$/);
  const counted = quantity && entitySigns(quantity[2]);
  if (counted) return [numbers[quantity[1]] ?? quantity[1], ...counted];
  return null;
}

function literalList(value) {
  const parts = normalize(value).replace(/[.!]$/, '').split(/\s+(and|dan)\s+/);
  if (parts.length < 3 || parts.length > 7) return null;
  const gloss = [];
  for (let i = 0; i < parts.length; i += 2) {
    const signs = entity(parts[i]);
    if (!signs) return null;
    if (i) gloss.push('DAN');
    gloss.push(...signs);
  }
  return gloss;
}

function clause(value, allowEntity = false) {
  const direct = translateLocal(value);
  if (direct.gloss.length) return { gloss: direct.gloss, markers: direct.nonManualMarkers };
  const input = normalize(value);
  if (allowEntity && entity(input)) return { gloss: entity(input), markers: [] };
  // Finite present-tense constructions. Unmatched words cannot disappear.
  const subject = Object.keys(subjects).find(word => input.startsWith(word + ' '));
  if (!subject) return null;
  let remaining = input.slice(subject.length + 1);
  const gloss = [subjects[subject]];
  const markers = [];
  if (/^(?:do not|don't|does not|doesn't|tidak|tak) /.test(remaining)) {
    remaining = remaining.replace(/^(?:do not|don't|does not|doesn't|tidak|tak) /, '');
    gloss.push('TIDAK'); markers.push({ kind: 'negation', cue: 'headshake', scope: 'clause' });
  }
  let predicateCount = 0;
  for (let i = 0; i < 3; i++) {
    const verb = Object.keys(predicates).sort((a, b) => b.length - a.length).find(word => remaining === word || remaining.startsWith(word + ' '));
    if (!verb) break;
    const sign = predicates[verb];
    // A modal can precede one action. Other verb chains require new rules.
    if (predicateCount && !['PERLU', 'MAHU', 'BOLEH'].includes(gloss.at(-1))) return null;
    gloss.push(sign); predicateCount++;
    remaining = remaining.slice(verb.length).trim().replace(/^to /, '');
  }
  if (!predicateCount) return null;
  let today = false;
  if (/(?:^| )(?:today|hari ini)$/.test(remaining)) { today = true; remaining = remaining.replace(/(?:^| )(?:today|hari ini)$/, ''); }
  const purpose = remaining.split(/ (?:for|untuk) /);
  if (purpose.length > 2) return null;
  const object = remaining ? entity(purpose[0]) : [];
  if (!object || (!remaining && !['FAHAM', 'PERGI'].includes(gloss.at(-1)))) return null;
  gloss.push(...object);
  if (purpose.length === 2) {
    const target = entity(purpose[1]);
    if (!target) return null;
    gloss.push('UNTUK', ...target);
  }
  if (today) gloss.push('HARI-INI');
  return { gloss, markers };
}

/** Build an input-specific semantic draft, rather than selecting a canned reply. */
export function translateComposed(text) {
  const input = text.trim();
  const base = { source: text, interpretation: text, status: 'requires_validation', formulaId: 'COMPOSED',
    gloss: [], nonManualMarkers: [], unsupportedVocabulary: [], issues: [{ code: 'LINGUISTIC_VALIDATION_REQUIRED', message: 'Composed sign order and transitions require BIM review.' }], matchSource: 'local-composition', requiresMeaningConfirmation: true };
  if (!input || input.length > 2000) return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['Use one short message.'] });
  const sentences = (input.match(/[^.!?]+[.!?]?/g) ?? []).map(value => value.trim()).filter(Boolean);
  if (sentences.length > 1) {
    if (sentences.length > 4) return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['Use at most four short sentences.'] });
    const plans = sentences.map(sentence => {
      const direct = translateLocal(sentence);
      return direct.gloss.length ? direct : translateComposed(sentence);
    });
    if (plans.some(plan => !plan.gloss.length)) return planPlayback({ ...base, status: 'unsupported', missingConcepts: plans.flatMap(plan => plan.missingConcepts ?? (!plan.gloss.length ? [plan.source] : [])) });
    return planPlayback({ ...base, gloss: plans.flatMap(plan => plan.gloss), nonManualMarkers: plans.flatMap(plan => plan.nonManualMarkers),
      reviewReasons: plans.flatMap(plan => plan.reviewReasons) }, { addQuestionPrefix: false });
  }
  // Questions, alternatives, conditional scope and past/future tense need their own
  // reviewed constructions; they cannot be flattened to affirmative statements.
  if (/\?|\b(?:if|unless|or|but|either|kalau|jika|atau|tetapi|maybe|mungkin|yesterday|semalam|tomorrow|esok|will|had|was|were|did)\b/i.test(input)) {
    return planPlayback({ ...base, status: 'unsupported', missingConcepts: ['Question, condition, alternative or time construction needs a complete supported formula.'] });
  }
  const list = literalList(input);
  if (list) return planPlayback({ ...base, gloss: list });
  const normalized = input.replace(/[.!]$/, '');
  const parts = normalized.split(/\s+(and|dan|because|kerana)\s+/i);
  if (parts.length > 7 || (parts.some(part => /^(?:because|kerana)$/i.test(part)) && parts.length > 3)) {
    return planPlayback({ ...base, status: 'ambiguous', missingConcepts: ['Split the message to clarify connector scope.'] });
  }
  const missingConcepts = [];
  for (let i = 0; i < parts.length; i += 2) {
    const connector = i ? /^(?:because|kerana)$/i.test(parts[i - 1]) ? 'KERANA' : 'DAN' : null;
    const parsed = clause(parts[i], connector === 'DAN');
    if (!parsed) { missingConcepts.push(parts[i]); continue; }
    if (connector) base.gloss.push(connector);
    base.gloss.push(...parsed.gloss);
    base.nonManualMarkers.push(...parsed.markers);
  }
  if (missingConcepts.length) return planPlayback({ ...base, gloss: [], status: 'unsupported', missingConcepts });
  return planPlayback(base);
}

/** Verify both source and paraphrase independently of model-reported confidence. */
export function selectComposition(text, proposal) {
  const expected = translateComposed(text);
  if (!proposal || !Array.isArray(proposal.gloss) || !Array.isArray(proposal.missing) || typeof proposal.meaning !== 'string') throw new Error('ILMU returned an invalid sign composition.');
  const paraphrase = translateComposed(proposal.meaning);
  const signature = plan => JSON.stringify([plan.gloss, plan.nonManualMarkers]);
  // A literal list has no implied speaker, possession, diagnosis or instruction.
  // Keep the user's exact caption if the model adds those to its English wording,
  // but only when every returned sign matches our independently parsed list.
  const verifiedList = literalList(text);
  if (verifiedList && !proposal.missing.length
    && JSON.stringify(verifiedList) === JSON.stringify(proposal.gloss)) {
    return { ...expected, interpretation: text, matchSource: 'ilmu-composition',
      originalWordingUsed: signature(expected) !== signature(paraphrase) };
  }
  if (!expected.gloss.length || signature(expected) !== signature(paraphrase)
    || JSON.stringify(expected.gloss) !== JSON.stringify(proposal.gloss) || proposal.missing.length) {
    return { ...expected, prototypePreviewAvailable: false, missingConcepts: [...new Set([...(expected.missingConcepts ?? []), ...proposal.missing, 'The proposed composition could not preserve every source detail.'])] };
  }
  return { ...expected, interpretation: proposal.meaning, matchSource: 'ilmu-composition' };
}
