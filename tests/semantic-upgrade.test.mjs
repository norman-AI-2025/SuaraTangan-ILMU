import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import consultations from './fixtures/consultations.json' with { type: 'json' };
import { interpretSemantics, translateSemantic, translateSemanticLocal } from '../engine/text-to-bim/semantics.mjs';

for (const { scenario, cases } of consultations) {
  test(scenario, () => {
    for (const [source, status, gloss] of cases) {
      const plan = translateSemanticLocal(source);
      assert.deepEqual([plan.translationStatus, plan.gloss], [status, gloss], source);
      assert.equal(plan.prototypePreviewAvailable, status === 'SUPPORTED', source);
      for (const clip of plan.clips) {
        assert.ok(existsSync(new URL('../3D_avatar/v2/' + clip.file, import.meta.url)), clip.file);
      }
    }
  });
}

test('polite paraphrases, permission, mixed language and compound actions preserve distinctions', () => {
  for (const [source, gloss] of [
    ['Please take a seat.', ['TOLONG', 'DUDUK']],
    ['Have a seat.', ['DUDUK']],
    ['Sila duduk.', ['TOLONG', 'DUDUK']],
    ['Awak boleh duduk sekarang.', ['AWAK', 'BOLEH', 'DUDUK', 'SEKARANG']],
    ['Sila take a seat dan tunggu.', ['TOLONG', 'DUDUK', 'DAN', 'TUNGGU']],
    ['Please consume a small amount of water.', ['TOLONG', 'MINUM', 'AIR', 'SEDIKIT-QUANTITY']],
    ['Do not take this medicine.', ['JANGAN', 'AMBIL', 'UBAT', 'INI']],
    ['Take two pills.', ['AMBIL', '2', 'PIL']],
    ['Saya demam dan batuk.', ['SAYA', 'DEMAM', 'DAN', 'BATUK']],
  ]) {
    const result = translateSemanticLocal(source);
    assert.deepEqual(result.gloss, gloss, source);
    assert.ok(result.prototypePreviewAvailable, source);
  }
});

const model = (signs, overrides = {}) => ({
  meaning: 'Model proposal', intent: 'statement', polarity: 'positive', tense: 'present', missing: [],
  clauses: [{ subject: null, action: null, signs: signs.map(sign => ({ sign })), negated: false, time: null }],
  ...overrides,
});

test('unsafe substitutions, missing detail and malformed responses cannot play', () => {
  for (const [source, analysis] of [
    ['Do not take this medicine.', model(['AMBIL', 'UBAT', 'INI'])],
    ['Left leg.', model(['KANAN', 'KAKI'])],
    ['Before eating.', model(['SELEPAS', 'MAKAN'])],
    ['Take two pills.', model(['AMBIL', '1', 'PIL'])],
    ['Take 12 pills.', model(['AMBIL', '2', 'PIL'])],
    ['Do you have asthma', model(['AWAK', 'ASMA'])],
    ['Mild pain.', model(['KUAT', 'SAKIT'])],
    ['Please remain seated.', model(['TOLONG', 'DUDUK'], { intent: 'instruction' })],
    ['I have malaria.', model(['SAYA', 'DEMAM'])],
    ['I have chest pain.', model(['SAYA', 'SAKIT'])],
    ['I had a cough last night.', model(['SAYA', 'BATUK'])],
    ['Take this medication.', model(['DOES-NOT-EXIST'])],
    ['Take this medication.', model([], { clauses: 'not an array' })],
  ]) assert.equal(interpretSemantics(source, analysis).prototypePreviewAvailable, false, source);
});

test('unseen wording reaches ILMU, but an unchecked proposal cannot authorize clinical playback', async () => {
  for (const source of ['Kindly take your seat.', 'Pleese take a seet.', 'Please take a seed.']) {
    const result = await translateSemantic(source, async received => {
      assert.equal(received, source);
      return { status: 'analyzed', analysis: model(['TOLONG', 'DUDUK'], { intent: 'instruction' }) };
    });
    assert.equal(result.translationStatus, 'REVIEW_REQUIRED', source);
    assert.deepEqual(result.gloss, ['TOLONG', 'DUDUK'], source);
    assert.equal(result.prototypePreviewAvailable, false, source);
  }
  const fallback = await translateSemantic('Are you running a fever?', async () => {
    throw new Error('connection refused');
  });
  assert.equal(fallback.translationStatus, 'SUPPORTED');
  assert.equal(fallback.languageStatus, undefined);
  assert.deepEqual(fallback.gloss, ['QUESTION', 'AWAK', 'DEMAM']);
});
