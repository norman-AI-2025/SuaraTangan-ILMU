import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/services/landmarkSmoothing.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { LandmarkSmoother } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const group = (id, x) => ({ id, color: '#fff', points: [[x, .5]], edges: [] });

test('display filter damps jitter without modifying raw landmarks', () => {
  const smoother = new LandmarkSmoother();
  smoother.update([group('left', .5)], 100);
  const raw = [group('left', .501)];
  const x = smoother.update(raw, 116)[0].points[0][0];
  assert.ok(x > .5 && x < .501);
  assert.equal(raw[0].points[0][0], .501);
});

test('fast signing follows more closely than small jitter', () => {
  const movement = distance => {
    const smoother = new LandmarkSmoother();
    smoother.update([group('left', .5)], 100);
    return (smoother.update([group('left', .5 + distance)], 116)[0].points[0][0] - .5) / distance;
  };
  assert.ok(movement(.1) > movement(.001));
  assert.ok(movement(.1) > .8);
});

test('hand order changes do not blend one hand into the other', () => {
  const smoother = new LandmarkSmoother();
  smoother.update([group('left', .2), group('right', .8)], 100);
  const result = smoother.update([group('right', .8), group('left', .2)], 116);
  assert.equal(result[0].points[0][0], .8);
  assert.equal(result[1].points[0][0], .2);
});

test('missing hands clear immediately and long gaps reacquire without trails', () => {
  const smoother = new LandmarkSmoother();
  smoother.update([group('left', .2)], 100);
  assert.deepEqual(smoother.update([], 116), []);
  assert.equal(smoother.update([group('left', .8)], 132)[0].points[0][0], .8);
  assert.equal(smoother.update([group('left', .2)], 1000)[0].points[0][0], .2);
});
