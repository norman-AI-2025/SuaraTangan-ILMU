import defaultRules from './rules.json' with { type: 'json' };

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const words = value => value.match(/[a-z]+(?:'[a-z]+)?|\d+(?:\.\d+)?|[^\s\w]/g) ?? [];

/** Candidate gloss notation, not validated signing or animation instructions. */
export function createTranslator(inputRules = defaultRules) {
  const rules = structuredClone(inputRules);
  if (!rules.lexicons || !Array.isArray(rules.formulas) || !rules.formulas.length) throw new Error('Rules require lexicons and formulas.');
  const ids = new Set();
  const compiled = rules.formulas.map(formula => {
    if (!formula.id || ids.has(formula.id)) throw new Error('Formula IDs must be unique.');
    ids.add(formula.id);
    if (!['required', 'validated'].includes(formula.validation) || !Array.isArray(formula.markers) || !Array.isArray(formula.order) || !Array.isArray(formula.patterns) || !formula.patterns.length) throw new Error(`Invalid formula ${formula.id}`);
    if (formula.validation === 'validated' && !formula.validationEvidence) throw new Error(`Validation evidence required: ${formula.id}`);
    const patterns = formula.patterns.map(pattern => {
      const slots = [];
      const source = pattern.replace(/\{(\w+)\}/g, (_, slot) => {
        if (!rules.lexicons[slot] || slots.includes(slot)) throw new Error(`Invalid slot ${slot} in ${formula.id}`);
        slots.push(slot);
        const alternatives = Object.keys(rules.lexicons[slot]).sort((a, b) => b.length - a.length).map(escape);
        if (slot === 'quantity') alternatives.push('[1-9]\\d*');
        return `(?<${slot}>${alternatives.join('|')})`;
      });
      for (const item of formula.order) {
        if (!item.startsWith('=') && item !== '$verb' && !rules.lexicons[item.replace(/\?$/, '')]) throw new Error(`Unknown output slot ${item}`);
        if (!item.startsWith('=') && item !== '$verb' && !item.endsWith('?') && !slots.includes(item)) throw new Error(`Required output slot ${item} is missing in ${formula.id}`);
      }
      for (const slot of slots) if (!formula.order.some(item => item.replace(/\?$/, '') === slot)) throw new Error(`Semantic slot ${slot} would be discarded in ${formula.id}`);
      return { expression: new RegExp(`^(?:${source})$`, 'd'), slots };
    });
    return { ...formula, patterns };
  });
  const ambiguity = rules.ambiguityPatterns.map(pattern => new RegExp(pattern));
  const vocabulary = [...Object.values(rules.lexicons).flatMap(lexicon => Object.keys(lexicon)), ...rules.grammarWords]
    .map(words).sort((a, b) => b.length - a.length);

  return function translate(text) {
    if (typeof text !== 'string') throw new TypeError('English input must be a string.');
    const normalized = normalize(text);
    const clause = normalized.replace(/[.!?]$/, '').trim();
    const result = { source: text, normalized, rulesVersion: rules.version, status: 'unsupported', formulaId: null,
      semantics: null, gloss: [], nonManualMarkers: [], issues: [], unsupportedVocabulary: [], readyForPlayback: false };
    const issue = (code, message, details = {}) => result.issues.push({ code, message, ...details });
    if (!clause) { issue('EMPTY_INPUT', 'Enter a sentence.'); return result; }
    if (clause.length > 2000) { issue('INPUT_TOO_LONG', 'Translate one short clause at a time.'); return result; }
    // Longest phrase coverage is diagnostic only. It never chooses a formula.
    const tokens = words(clause);
    for (let index = 0; index < tokens.length;) {
      const phrase = vocabulary.find(candidate => candidate.every((token, offset) => token === tokens[index + offset]));
      if (phrase) index += phrase.length;
      else { if (!/^[1-9]\d*$/.test(tokens[index])) result.unsupportedVocabulary.push(tokens[index]); index++; }
    }
    result.unsupportedVocabulary = [...new Set(result.unsupportedVocabulary)];
    if (result.unsupportedVocabulary.length) issue('UNSUPPORTED_VOCABULARY', 'Vocabulary cannot be safely represented.', { vocabulary: result.unsupportedVocabulary });
    if (ambiguity.some(pattern => pattern.test(clause))) {
      result.status = 'ambiguous';
      issue('AMBIGUOUS_MEANING', 'Resolve uncertainty, references, alternatives or multiple clauses before translation.');
      return result;
    }
    const candidates = [];
    for (const formula of compiled) for (const pattern of formula.patterns) {
      const match = pattern.expression.exec(clause);
      if (!match) continue;
      const question = formula.markers.some(marker => /question/.test(marker.kind));
      if (normalized.endsWith('?') && !question) continue; // Never erase interrogative intent.
      const slots = Object.fromEntries(pattern.slots.map(slot => {
        const source = match.groups[slot];
        return [slot, { source, gloss: rules.lexicons[slot][source] ?? source, span: match.indices.groups[slot] }];
      }));
      // Resolve the instruction predicate from the matched construction, not word substitution.
      const verb = slots.medicine ? (/\bapply\b/.test(clause) ? 'SAPU' : 'AMBIL') : '';
      const gloss = formula.order.flatMap(item => {
        if (item.startsWith('=')) return item.slice(1).split(' ');
        if (item === '$verb') return verb ? [verb] : [];
        return slots[item.replace(/\?$/, '')]?.gloss.split(' ') ?? [];
      });
      candidates.push({ formula, slots, gloss, question });
    }
    const unique = [...new Map(candidates.map(candidate => [candidate.formula.id + JSON.stringify(candidate.slots), candidate])).values()];
    if (unique.length > 1) {
      result.status = 'ambiguous';
      issue('MULTIPLE_FORMULAS', 'More than one semantic interpretation matched.', { formulas: unique.map(candidate => candidate.formula.id) });
      return result;
    }
    if (!unique.length) { issue('UNSUPPORTED_CONSTRUCTION', 'No complete formula matches; no partial translation was emitted.'); return result; }
    const { formula, slots, gloss, question } = unique[0];
    if (result.unsupportedVocabulary.length) return result;
    // Avoid assigning another person's body to the grammatical subject.
    const explicitOwner = clause.match(/pain in (my|your) /)?.[1];
    if (explicitOwner && rules.lexicons.owner[explicitOwner] !== slots.subject?.gloss) {
      result.status = 'ambiguous'; issue('OWNER_CONFLICT', 'The subject and body owner differ; clarify who has the pain.'); return result;
    }
    result.formulaId = formula.id;
    result.semantics = { intent: question ? 'question' : formula.markers.some(marker => /instruction|prohibition/.test(marker.kind)) ? 'instruction' : 'statement',
      polarity: formula.markers.some(marker => /negation|prohibition/.test(marker.kind)) ? 'negative' : 'positive', slots };
    result.gloss = gloss;
    result.nonManualMarkers = formula.markers.map(marker => ({ ...marker, start: 0, end: gloss.length, validation: formula.validation }));
    result.status = formula.validation === 'validated' ? 'translated' : 'requires_validation';
    if (formula.validation !== 'validated') issue('LINGUISTIC_VALIDATION_REQUIRED', 'Candidate gloss order, lexical signs and non-manual scope require review by qualified BIM users.', { formulaId: formula.id });
    return result;
  };
}

export const translate = createTranslator();
