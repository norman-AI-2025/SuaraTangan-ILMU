import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../engine/text-to-bim/rules.json' with { type: 'json' };
import { createTranslator, translate } from '../engine/text-to-bim/index.mjs';

const examples = [
  ['F01', 'I have a headache.', ['SAYA', 'SAKIT-KEPALA']],
  ['F02', 'My left arm is swollen.', ['SAYA', 'LENGAN', 'KIRI', 'BENGKAK']],
  ['F03', 'I have pain in my lower back.', ['SAYA', 'PINGGANG', 'SAKIT']],
  ['F04', 'I feel exhausted.', ['SAYA', 'PENAT']],
  ['F05', 'I have had a fever for three days.', ['3', 'HARI', 'SAYA', 'DEMAM']],
  ['F06', 'I have had a cough since last night.', ['MALAM', 'SEMALAM', 'SEJAK', 'SAYA', 'BATUK']],
  ['F07', 'I have severe stomach pain.', ['SAYA', 'SAKIT-PERUT', 'TERUK']],
  ['F08', "I don't have a fever.", ['SAYA', 'DEMAM', 'TIDAK']],
  ['F09', 'My leg is not numb.', ['SAYA', 'KAKI', 'KEBAS', 'TIDAK']],
  ['F10', 'Do you have a fever?', ['QUESTION', 'AWAK', 'DEMAM']],
  ['F11', 'Where do you have pain?', ['QUESTION', 'AWAK', 'SAKIT', 'MANA']],
  ['F12', 'How long have you had a headache?', ['QUESTION', 'AWAK', 'SAKIT-KEPALA', 'BERAPA', 'LAMA']],
  ['F13', 'Please apply the cream to your skin.', ['AWAK', 'KULIT', 'KRIM', 'SAPU']],
  ['F14', 'Do not take this medicine.', ['AWAK', 'UBAT', 'INI', 'AMBIL', 'JANGAN']],
  ['F15', 'When did your cough start?', ['QUESTION', 'AWAK', 'BATUK', 'MULA', 'BILA']],
];
for (const [id, sentence, gloss] of examples) test(`${id}: ${sentence}`, () => {
  const output = translate(sentence);
  assert.equal(output.formulaId, id, JSON.stringify(output));
  assert.equal(output.status, 'requires_validation');
  assert.deepEqual(output.gloss, gloss);
  assert.equal(output.readyForPlayback, false);
  assert.ok(output.issues.some(issue => issue.code === 'LINGUISTIC_VALIDATION_REQUIRED'));
});

test('exactly fifteen distinct candidate formulas have sentence coverage', () => {
  assert.equal(rules.formulas.length, 15);
  assert.deepEqual(new Set(examples.map(([id]) => id)), new Set(rules.formulas.map(formula => formula.id)));
});
test('phrase synonyms, case, curly apostrophes and quantities preserve meaning', () => {
  assert.deepEqual(translate('  I DON’T have a fever! ').gloss, translate('I have no fever.').gloss);
  assert.deepEqual(translate('I have pain in my abdomen.').gloss, translate('My stomach hurts.').gloss);
  const duration = translate('I have a cough for 12 weeks.');
  assert.deepEqual(duration.gloss, ['12', 'MINGGU', 'SAYA', 'BATUK']);
  assert.equal(duration.semantics.slots.quantity.source, '12');
  assert.equal(duration.normalized.slice(...duration.semantics.slots.quantity.span), '12');
});
test('non-manual grammatical markers are scoped independently of gloss', () => {
  for (const [sentence, kind, cue] of [
    ['I have no fever.', 'negation', 'headshake'],
    ['Do you have a fever?', 'yes-no-question', 'raised-eyebrows'],
    ['Where do you hurt?', 'wh-question', 'furrowed-eyebrows'],
    ['Please rest.', 'instruction', 'directive-expression'],
    ["Don't drink water.", 'prohibition', 'headshake'],
  ]) {
    const output = translate(sentence);
    assert.deepEqual(output.nonManualMarkers[0], { kind, cue, scope: 'clause', start: 0, end: output.gloss.length, validation: 'required' });
  }
});
test('unsupported medical details never disappear into a partial translation', () => {
  for (const sentence of ['I have malaria.', 'Take 500 mg of medicine twice daily.', 'I have a fever for zero days.', 'I have chest pain after exercise.', 'I have a fever. I have a cough.', 'I have a fever?', 'I had a fever.', 'Please take the medicine for three days.']) {
    const output = translate(sentence);
    assert.equal(output.status, 'unsupported', sentence);
    assert.deepEqual(output.gloss, [], sentence);
  }
  assert.ok(translate('I have malaria.').unsupportedVocabulary.includes('malaria'));
});
test('ambiguous references, negation scope and multiple clauses need clarification', () => {
  for (const sentence of ['Maybe I have a fever.', 'I have a fever or a cough.', 'It hurts.', 'I do not think I have a fever.', 'I have a fever but no cough.', 'I have pain in your arm.']) {
    const output = translate(sentence);
    assert.equal(output.status, 'ambiguous', sentence);
    assert.deepEqual(output.gloss, []);
  }
});
test('JSON customization changes synonyms and ordering without modifying the engine', () => {
  const custom = structuredClone(rules);
  custom.lexicons.symptom['a temperature'] = 'DEMAM';
  custom.formulas[0].order = ['symptom', 'subject'];
  assert.deepEqual(createTranslator(custom)('I have a temperature.').gloss, ['DEMAM', 'SAYA']);
  assert.deepEqual(translate('I have a fever.').gloss, ['SAYA', 'DEMAM']);
});
test('overlapping formulas are reported rather than selected by priority', () => {
  const custom = structuredClone(rules);
  custom.formulas.push({ ...custom.formulas[0], id: 'overlap' });
  const output = createTranslator(custom)('I have a fever.');
  assert.equal(output.status, 'ambiguous');
  assert.deepEqual(output.gloss, []);
  assert.equal(output.issues[0].code, 'MULTIPLE_FORMULAS');
});
test('invalid configurations and false validation claims are rejected', () => {
  const duplicate = structuredClone(rules);
  duplicate.formulas.push(duplicate.formulas[0]);
  assert.throws(() => createTranslator(duplicate), /unique/);
  const unreviewed = structuredClone(rules);
  unreviewed.formulas[0].validation = 'validated';
  assert.throws(() => createTranslator(unreviewed), /evidence/);
  const unknown = structuredClone(rules);
  unknown.formulas[0].patterns = ['{missing}'];
  assert.throws(() => createTranslator(unknown), /Invalid slot/);
  const lossy = structuredClone(rules);
  lossy.formulas[4].order = ['subject', 'symptom'];
  assert.throws(() => createTranslator(lossy), /would be discarded/);
  const missing = structuredClone(rules);
  missing.formulas[0].order = ['subject', 'condition'];
  assert.throws(() => createTranslator(missing), /Required output slot/);
});
test('empty, invalid and excessive input is handled explicitly', () => {
  assert.equal(translate(' ').issues[0].code, 'EMPTY_INPUT');
  assert.equal(translate('a'.repeat(2001)).issues[0].code, 'INPUT_TOO_LONG');
  assert.throws(() => translate(null), TypeError);
});
