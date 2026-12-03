import test from 'node:test';
import assert from 'node:assert/strict';
import { translateGlossSequence } from '../engine/text-to-bim/semantics.mjs';

test('a typed gloss sequence plays its clips directly', () => {
  for (const [input, gloss] of [
    ['SAYA DEMAM', ['SAYA', 'DEMAM']],
    ['QUESTION AWAK FAHAM', ['QUESTION', 'AWAK', 'FAHAM']],
    ['2 PIL', ['2', 'PIL']],
    ['TERIMA-KASIH', ['TERIMA-KASIH']],
    ['SAYA PERLU SINAR-X DAN BEDAH', ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'BEDAH']],
  ]) {
    const plan = translateGlossSequence(input);
    assert.deepEqual(plan.gloss, gloss, input);
    assert.equal(plan.prototypePreviewAvailable, true, input);
    assert.equal(plan.clips.length, gloss.length, input);
    assert.equal(plan.readyForPlayback, false, input);
    assert.equal(plan.requiresMeaningConfirmation, true, input);
    assert.equal(plan.matchSource, 'local-gloss', input);
  }
});

test('multi-sign glosses resolve as units, longest phrase first', () => {
  assert.deepEqual(translateGlossSequence('SAKIT KEPALA').gloss, ['SAKIT-KEPALA']);
  assert.deepEqual(translateGlossSequence('SINAR X').gloss, ['SINAR-X']);
  assert.deepEqual(translateGlossSequence('DUA PIL').gloss, ['2', 'PIL']);
});

test('MALAM SEMALAM does not silently lose its nighttime detail', () => {
  const plan = translateGlossSequence('MALAM SEMALAM SEJAK SAYA BATUK');
  assert.equal(plan.prototypePreviewAvailable, false);
  assert.match(plan.missingConcepts.join(' '), /nighttime/);
  assert.deepEqual(translateGlossSequence('SEMALAM SEJAK SAYA BATUK').gloss, ['SEMALAM', 'SEJAK', 'SAYA', 'BATUK']);
});

test('unknown tokens block with a named message, never a partial sequence', () => {
  const plan = translateGlossSequence('SAYA XYZ');
  assert.deepEqual(plan.gloss, []);
  assert.equal(plan.prototypePreviewAvailable, false);
  assert.match(plan.missingConcepts.join('; '), /XYZ/);
  // Lowercase sentences are not gloss notation and fall through to the
  // sentence paths; the gloss path does not shadow them.
  assert.equal(translateGlossSequence('I have a fever.').prototypePreviewAvailable, false);
  assert.equal(translateGlossSequence('x-ray and fever').prototypePreviewAvailable, false);
  assert.equal(translateGlossSequence('I would like an x-ray done.').prototypePreviewAvailable, false);
});

test('gloss input bounds are enforced', () => {
  assert.equal(translateGlossSequence('').prototypePreviewAvailable, false);
  assert.equal(translateGlossSequence('x'.repeat(2001)).prototypePreviewAvailable, false);
  assert.equal(translateGlossSequence('SAYA '.repeat(20).trim()).prototypePreviewAvailable, false);
});
