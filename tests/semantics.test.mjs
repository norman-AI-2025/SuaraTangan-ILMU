import { assets } from '../engine/text-to-bim/playback.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretSemantics, translateSemantic, translateSemanticLocal, semanticVocabulary, semanticsOfLocal } from '../engine/text-to-bim/semantics.mjs';

const analysis = (over = {}) => ({
  meaning: 'I need an x-ray and two pills today.',
  intent: 'statement', polarity: 'positive', tense: 'present',
  clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'SINAR-X' }, { sign: 'PIL', quantity: 'two' }], negated: false, connector: null, time: 'today' }],
  missing: [], ...over,
});

test('natural paraphrases, synonyms and mixed languages are accepted through ILMU semantics', () => {
  // Each source is a natural phrasing the local regex rules reject; the ILMU
  // semantic analysis (verified below) unlocks the same complete sequences.
  const cases = [
    ['Saya perlukan x-ray dan dua pil hari ini.', analysis(), ['SAYA', 'PERLU', 'SINAR-X', '2', 'PIL', 'HARI-INI']],
    ['I require an x-ray and two pills today.', analysis(), ['SAYA', 'PERLU', 'SINAR-X', '2', 'PIL', 'HARI-INI']],
    ['Boleh saya faham?', { meaning: 'Can I understand?', intent: 'question', polarity: 'positive', tense: 'present',
      clauses: [{ subject: 'SAYA', action: 'BOLEH', signs: [{ sign: 'FAHAM', quantity: null }], negated: false, connector: null, time: null }], missing: [] }, null],
  ];
  for (const [source, proposed, gloss] of cases) {
    const plan = interpretSemantics(source, proposed);
    assert.equal(plan.matchSource, 'ilmu-semantics', source);
    assert.equal(plan.requiresMeaningConfirmation, true, source);
    if (gloss) assert.deepEqual(plan.gloss, gloss, source);
  }
});

test('the local translator remains the offline fallback with identical behaviour', async () => {
  for (const [source, gloss] of [
    ['I have a fever.', ['SAYA', 'DEMAM']],
    ['I need an x-ray and surgery.', ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'BEDAH']],
  ]) {
    const plan = translateSemanticLocal(source);
    assert.deepEqual(plan.gloss, gloss, source);
    assert.equal(plan.prototypePreviewAvailable, true, source);
    assert.equal(plan.readyForPlayback, false, source);
  }
  // Input the local rules cannot parse, with no extractor: local unsupported plan.
  const offline = await translateSemantic('I was hoping for an x-ray.');
  assert.equal(offline.gloss.length, 0);
  assert.notEqual(offline.prototypePreviewAvailable, true);
});

test('multiple symptoms in one message combine through the clause grammar', () => {
  const plan = interpretSemantics('Saya demam dan batuk.', {
    meaning: 'I have a fever and a cough.', intent: 'statement', polarity: 'positive', tense: 'present',
    clauses: [
      { subject: 'SAYA', action: 'ADA', signs: [{ sign: 'DEMAM', quantity: null }], negated: false, connector: null, time: null },
      { subject: 'SAYA', action: null, signs: [{ sign: 'BATUK', quantity: null }], negated: false, connector: 'and', time: null },
    ], missing: [],
  });
  assert.deepEqual(plan.gloss, ['SAYA', 'ADA', 'DEMAM', 'DAN', 'BATUK']);
  assert.equal(plan.translationStatus, 'REVIEW_REQUIRED');
  // A different second subject must not be elided.
  const both = interpretSemantics('Saya demam dan awak batuk.', {
    meaning: 'I have a fever and you cough.', intent: 'statement', polarity: 'positive', tense: 'present',
    clauses: [
      { subject: 'SAYA', action: 'ADA', signs: [{ sign: 'DEMAM', quantity: null }], negated: false, connector: null, time: null },
      { subject: 'AWAK', action: null, signs: [{ sign: 'BATUK', quantity: null }], negated: false, connector: 'and', time: null },
    ], missing: [],
  });
  assert.deepEqual(both.gloss, ['SAYA', 'ADA', 'DEMAM', 'DAN', 'AWAK', 'BATUK']);
});

test('yes-no questions need review and polarity can never be flipped by the model', () => {
  const question = interpretSemantics('Awak perlukan x-ray?', analysis({
    intent: 'question', meaning: 'Do you need an x-ray?',
    clauses: [{ subject: 'AWAK', action: 'PERLU', signs: [{ sign: 'SINAR-X', quantity: null }], negated: false, connector: null, time: null }],
  }));
  assert.deepEqual(question.gloss, ['QUESTION', 'AWAK', 'PERLU', 'SINAR-X']);
  assert.ok(question.nonManualMarkers.some(marker => marker.kind === 'yes-no-question'));
  assert.deepEqual(question.missingAssets, []);
  assert.equal(question.prototypePreviewAvailable, false, 'the model proposal is not independently verified');

  const negated = interpretSemantics('Saya tak perlukan pembedahan.', analysis({
    meaning: 'I do not need surgery.', polarity: 'negative',
    clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'PEMBEDAHAN', quantity: null }], negated: true, connector: null, time: null }],
  }));
  assert.deepEqual(negated.gloss, ['SAYA', 'PERLU', 'PEMBEDAHAN', 'TIDAK']);
  assert.ok(negated.nonManualMarkers.some(marker => marker.cue === 'headshake'));

  // The model claims negation the source does not have.
  assert.equal(interpretSemantics('I need surgery.', analysis({ polarity: 'negative', clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'BEDAH', quantity: null }], negated: true, connector: null, time: null }] })).prototypePreviewAvailable, false);
  // The model drops negation present in the source.
  assert.equal(interpretSemantics('I do not need surgery.', analysis()).prototypePreviewAvailable, false);
});

test('every quantity must survive into the validated analysis', () => {
  // Missing quantity in analysis blocks the sentence.
  const dropped = interpretSemantics('I need two pills today.', analysis({
    clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'PIL', quantity: null }], negated: false, connector: null, time: 'today' }],
  }));
  assert.equal(dropped.prototypePreviewAvailable, false);
  assert.match(dropped.missingConcepts.join('; '), /quantities 2/);
  // Malay number words in the source are independent evidence too.
  const malay = interpretSemantics('Saya perlukan dua pil.', analysis({
    meaning: 'I need two pills.',
    clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'PIL', quantity: null }], negated: false, connector: null, time: null }],
  }));
  assert.equal(malay.prototypePreviewAvailable, false);
  // Quantities above ten are unsupported medical detail, never approximated.
  const overdose = interpretSemantics('Take twelve pills.', analysis({
    intent: 'instruction', meaning: 'Take twelve pills.',
    clauses: [{ subject: null, action: 'AMBIL', signs: [{ sign: 'PIL', quantity: 'twelve' }], negated: false, connector: null, time: null }],
  }));
  assert.equal(overdose.prototypePreviewAvailable, false);
  assert.match(overdose.missingConcepts.join('; '), /1-10 only/);
});

test('hallucinated signs, wrong types and unsupported actions never play', () => {
  const hallucination = interpretSemantics('I need an x-ray.', analysis({
    clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'XRAY-SCAN', quantity: null }], negated: false, connector: null, time: null }],
  }));
  assert.equal(hallucination.prototypePreviewAvailable, false);
  assert.match(hallucination.missingConcepts.join('; '), /not available/);
  // Non-manifest subject/action are rejected as unsupported concepts.
  for (const over of [
    { clauses: [{ subject: 'AWAK-2', action: 'PERLU', signs: [], negated: false, connector: null, time: null }] },
    { clauses: [{ subject: 'SAYA', action: 'BELIEVE', signs: [{ sign: 'PIL', quantity: null }], negated: false, connector: null, time: null }] },
    { clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'PIL', quantity: null }], negated: false, connector: 'or', time: null }] },
    { clauses: [{ subject: 'SAYA', action: 'PERLU', signs: [{ sign: 'PIL', quantity: null }], negated: false, connector: null, time: 'tomorrow' }] },
  ]) assert.equal(interpretSemantics('I need pills.', analysis(over)).prototypePreviewAvailable, false);
  // Unsupported medical instructions are never approximated by the validator.
  const instruction = interpretSemantics('Please take 500 mg of paracetamol twice daily.', analysis({
    intent: 'instruction', meaning: 'Take paracetamol.',
    clauses: [{ subject: null, action: 'AMBIL', signs: [{ sign: 'PIL', quantity: 500 }], negated: false, connector: null, time: null }],
  }));
  assert.equal(instruction.prototypePreviewAvailable, false);
});

test('tense, severity and other unsupported details are reported, never silently dropped', () => {
  const past = interpretSemantics('I had surgery.', analysis({
    meaning: 'I had surgery.', tense: 'past',
    clauses: [{ subject: 'SAYA', action: 'ADA', signs: [{ sign: 'BEDAH', quantity: null }], negated: false, connector: null, time: null }],
  }));
  assert.equal(past.prototypePreviewAvailable, false);
  assert.match(past.missingConcepts.join('; '), /Tense "past"/);
  const severe = interpretSemantics('I have severe asthma.', analysis({
    meaning: 'I have asthma.',
    clauses: [{ subject: 'SAYA', action: 'ADA', signs: [{ sign: 'ASMA', quantity: null }], negated: false, connector: null, time: null }],
  }));
  assert.equal(severe.prototypePreviewAvailable, false);
  assert.match(severe.missingConcepts.join('; '), /severity/);
});

test('the ILMU extractor is used only when local parsing fails and falls back on error', async () => {
  // Local input never reaches the extractor.
  let called = 0;
  const local = await translateSemantic('I have a fever.', async () => { called++; return { status: 'analyzed', analysis: analysis() }; });
  assert.equal(called, 0);
  assert.deepEqual(local.gloss, ['SAYA', 'DEMAM']);
  // Unparseable wording can offer a locally playable draft for user confirmation.
  const plan = await translateSemantic('I was hoping for an x-ray.', async () => ({ status: 'analyzed', analysis: analysis({ meaning: 'I would like an x-ray.',
    clauses: [{ subject: 'SAYA', action: 'MAHU', signs: [{ sign: 'SINAR-X', quantity: null }], negated: false, connector: null, time: null }] }) }));
  assert.equal(plan.matchSource, 'ilmu-draft');
  assert.equal(plan.prototypePreviewAvailable, true);
  assert.equal(plan.requiresMeaningConfirmation, true);
  assert.equal(plan.interpretation, 'I would like an x-ray.');
  assert.deepEqual(plan.gloss, ['SAYA', 'MAHU', 'SINAR-X']);
  // Extractor failure returns the local unsupported draft with a status.
  const failed = await translateSemantic('I was hoping for an x-ray.', async () => ({ status: 'provider_unavailable', analysis: null }));
  assert.equal(failed.gloss.length, 0);
  assert.equal(failed.languageStatus, 'provider_unavailable');
  const thrown = await translateSemantic('I was hoping for an x-ray.', async () => { throw new Error('offline'); });
  assert.equal(thrown.languageStatus, 'unavailable');
});

test('an ILMU draft with a mismatched caption or dropped quantity cannot play', async () => {
  const clauses = [{ subject: 'SAYA', action: null, signs: [{ sign: 'DEMAM' }], negated: false, connector: null, time: null }];
  for (const [source, meaning] of [
    ['I am running a temperature.', 'I have a cough.'],
    ['I am running a temperature for two days.', 'I have a fever.'],
  ]) {
    const plan = await translateSemantic(source, async () => ({ status: 'analyzed', analysis: analysis({ meaning, clauses }) }));
    assert.equal(plan.prototypePreviewAvailable, false, source);
  }
});

test('semantic vocabulary is complete and constrained to the manifest', () => {
  const vocabulary = semanticVocabulary();
  assert.equal(vocabulary.signs.length, assets.length);
  for (const sign of vocabulary.signs) {
    assert.ok(sign.id.length > 0);
    assert.ok(typeof sign.meaning === 'string' && sign.meaning.length > 0);
  }
  assert.ok(vocabulary.subjects.includes('SAYA') && vocabulary.subjects.includes('AWAK'));
  assert.ok(['PERLU', 'MAHU', 'BOLEH', 'ADA', 'RASA', 'FAHAM', 'AMBIL', 'PERGI'].every(sign => vocabulary.actions.includes(sign)));
});

test('local semantic extraction mirrors the local translator output', () => {
  const semantics = semanticsOfLocal('I need an x-ray and surgery.');
  assert.ok(semantics);
  assert.deepEqual(semantics.gloss, ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'BEDAH']);
  assert.equal(semantics.analysis.intent, 'statement');
  assert.equal(semantics.analysis.polarity, 'positive');
  assert.equal(semanticsOfLocal('I need urgent surgery right now please.'), null);
});
