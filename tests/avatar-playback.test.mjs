import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { assets, catalogue, translateLocal, selectInterpretation } from '../engine/text-to-bim/playback.mjs';

test('manifest covers every supplied avatar once and has no missing files', () => {
  const actual = readdirSync(new URL('../3D_avatar/v2/', import.meta.url), { recursive: true }).filter(file => file.endsWith('.mp4')).sort();
  assert.deepEqual(assets.map(asset => asset.file).sort(), actual);
  assert.equal(new Set(assets.map(asset => asset.gloss)).size, assets.length);
  for (const asset of assets) assert.ok(statSync(new URL(`../3D_avatar/v2/${asset.file}`, import.meta.url)).size > 0);
});

test('English and Malay phrases resolve locally to complete prototype sequences', () => {
  for (const text of ['I have a fever.', 'Saya demam.', 'I feel tired.', 'My shoulder is swollen.']) {
    const result = translateLocal(text);
    assert.equal(result.prototypePreviewAvailable, true, text);
    assert.equal(result.clips.length, result.gloss.length);
    assert.equal(result.readyForPlayback, false);
  }
  assert.deepEqual(translateLocal('Saya demam.').gloss, ['SAYA', 'DEMAM']);
});

test('every avatar can be looked up without unsafe semantic aliases', () => {
  for (const asset of assets) {
    const output = translateLocal(asset.gloss.replaceAll('-', ' '));
    assert.equal(output.prototypePreviewAvailable, true, asset.gloss);
    assert.deepEqual(output.gloss, [asset.gloss]);
  }
  const output = translateLocal('I have pain in my lower back.');
  assert.deepEqual(output.missingAssets, ['PINGGANG']);
  assert.equal(output.prototypePreviewAvailable, false);
});

test('missing quantities, vocabulary and unsupported signs never become partial playback', () => {
  for (const text of ['I have a fever for 12 days.', 'I have malaria.', 'Maybe I have a fever.']) {
    assert.equal(translateLocal(text).prototypePreviewAvailable, false, text);
  }
});

test('negation is carried manually by TIDAK and no longer blocked by the headshake marker', () => {
  const negated = translateLocal("I don't have a fever.");
  assert.deepEqual(negated.gloss, ['SAYA', 'DEMAM', 'TIDAK']);
  assert.ok(negated.nonManualMarkers.some(marker => marker.cue === 'headshake'));
  assert.equal(negated.missingMarkers.length, 0);
  assert.equal(negated.prototypePreviewAvailable, true);
});

test('yes-no questions play the question opener first', () => {
  const question = translateLocal('Do you have a fever?');
  assert.deepEqual(question.clips.map(clip => clip.gloss), ['QUESTION', 'AWAK', 'DEMAM']);
  assert.ok(question.nonManualMarkers.some(marker => marker.cue === 'raised-eyebrows'));
  assert.deepEqual(question.missingAssets, []);
  assert.equal(question.translationStatus, 'SUPPORTED');
  assert.equal(question.prototypePreviewAvailable, true);
});

test('ILMU may select only known catalogue meanings and cannot erase explicit details', () => {
  const candidate = catalogue.find(entry => entry.result.gloss.join(' ') === 'SAYA DEMAM');
  assert.ok(candidate);
  assert.equal(selectInterpretation('I am running a temperature.', candidate.id).requiresMeaningConfirmation, true);
  for (const text of ['I have a fever for three days.', 'Saya tak demam.', 'Do you have fever?', 'I have a fever and a cough.', 'He has a fever.']) {
    assert.throws(() => selectInterpretation(text, candidate.id), /exact local formula/);
  }
  assert.throws(() => selectInterpretation('Anything', 'invented'), /unknown interpretation/);
  for (const text of ['I have chest pain after exercise.', 'I am experiencing a fever after surgery.', 'I am suffering from a severe cough.', 'I had a fever.']) {
    assert.throws(() => selectInterpretation(text, candidate.id), /cannot be verified/);
  }
  const cough = catalogue.find(entry => entry.result.gloss.join(' ') === 'SAYA BATUK');
  assert.throws(() => selectInterpretation('I am running a temperature.', cough.id), /cannot be verified/);
});
