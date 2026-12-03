import test from 'node:test';
import assert from 'node:assert/strict';
import { translateComposed, selectComposition } from '../engine/text-to-bim/composition.mjs';

test('input-specific sequences combine clauses, connectors, modals and quantities', () => {
  const examples = [
    ['I need an x-ray and surgery.', ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'BEDAH']],
    ['I need an x-ray because I have asthma.', ['SAYA', 'PERLU', 'SINAR-X', 'KERANA', 'SAYA', 'ASMA']],
    ['I have a fever and a cough.', ['SAYA', 'DEMAM', 'DAN', 'BATUK']],
    ['Saya perlu sinar x dan pil.', ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'PIL']],
    ['I need to take two pills today.', ['SAYA', 'PERLU', 'AMBIL', '2', 'PIL', 'HARI-INI']],
    ['I can understand.', ['SAYA', 'BOLEH', 'FAHAM']],
    ['I need cream for skin.', ['SAYA', 'PERLU', 'KRIM', 'UNTUK', 'KULIT']],
    ['I need a pill.', ['SAYA', 'PERLU', '1', 'PIL']],
    ['I need to go today.', ['SAYA', 'PERLU', 'PERGI', 'HARI-INI']],
    ['Hello, what hurts? Thank you.', ['HELLO-AWAK-SAKIT-APA', 'TERIMA-KASIH']],
    ['The doctor needs an x-ray.', ['DOKTOR', 'PERLU', 'SINAR-X']],
  ];
  for (const [source, gloss] of examples) {
    const plan = translateComposed(source);
    assert.deepEqual(plan.gloss, gloss, source);
    assert.equal(plan.prototypePreviewAvailable, true, source);
    assert.equal(plan.readyForPlayback, false);
  }
});

test('missing signs, questions, unknown clauses, scope and clinical modifiers never disappear', () => {
  for (const source of ['You need an x-ray.', 'I need twelve pills.', 'I need 12 pills.', 'I need surgery tomorrow.',
    'I need an x-ray and a blood test.', 'I need urgent surgery.', 'I need surgery if I have asthma.',
    'Do you need surgery?', 'I need 500 mg of medicine.', 'I need surgery because I have asthma and a fever.',
    'I had surgery.', 'I need to take pills twice daily.']) {
    assert.equal(translateComposed(source).prototypePreviewAvailable, false, source);
  }
  assert.deepEqual(translateComposed('You need an x-ray.').missingAssets, ['AWAK']);
  assert.deepEqual(translateComposed('I need an x-ray and a blood test.').gloss, []);
  assert.equal(translateComposed('I do not need surgery.').prototypePreviewAvailable, true);
  assert.deepEqual(translateComposed('I do not need surgery.').gloss, ['SAYA', 'TIDAK', 'PERLU', 'BEDAH']);
  assert.ok(translateComposed('I do not need surgery.').nonManualMarkers.some(marker => marker.cue === 'headshake'));
});

test('ILMU must preserve verified source semantics, roles, sequence and every number', () => {
  const text = 'I need two pills today.';
  const expected = translateComposed(text);
  const valid = { gloss: expected.gloss, meaning: 'Saya perlu dua pil hari ini.', missing: [], status: 'composed' };
  assert.equal(selectComposition(text, valid).matchSource, 'ilmu-composition');
  for (const proposal of [
    { ...valid, gloss: ['SAYA', 'PERLU', 'PIL'] },
    { ...valid, meaning: 'I need three pills today.' },
    { ...valid, meaning: 'You need two pills today.' },
    { ...valid, meaning: 'I do not need two pills today.' },
    { ...valid, meaning: 'I need two pills.' },
    { ...valid, missing: ['a dose'] },
  ]) assert.equal(selectComposition(text, proposal).prototypePreviewAvailable, false);
  assert.equal(selectComposition('I need urgent surgery.', { gloss: ['SAYA', 'PERLU', 'BEDAH'], meaning: 'I need surgery.', missing: [] }).prototypePreviewAvailable, false);
});

test('literal lists keep the source caption when ILMU invents a subject or verb', () => {
  const proposal = { gloss: ['SINAR-X', 'DAN', 'DEMAM'], meaning: 'I have an x-ray and fever.', missing: [], status: 'composed' };
  const plan = selectComposition('x-ray and fever', proposal);
  assert.equal(plan.prototypePreviewAvailable, true);
  assert.equal(plan.interpretation, 'x-ray and fever');
  assert.equal(plan.originalWordingUsed, true);
  assert.deepEqual(plan.gloss, ['SINAR-X', 'DAN', 'DEMAM']);
  assert.deepEqual(translateComposed('An x-ray and a fever.').gloss, plan.gloss);
  for (const invalid of [
    { ...proposal, gloss: ['SAYA', 'ADA', ...proposal.gloss] },
    { ...proposal, gloss: ['SINAR-X', 'DAN', 'BATUK'] },
    { ...proposal, missing: ['a relationship'] },
  ]) assert.equal(selectComposition('x-ray and fever', invalid).prototypePreviewAvailable, false);
  assert.equal(selectComposition('x-ray and severe fever', proposal).prototypePreviewAvailable, false);
  assert.equal(selectComposition('x-ray and fever?', proposal).prototypePreviewAvailable, false);
});
