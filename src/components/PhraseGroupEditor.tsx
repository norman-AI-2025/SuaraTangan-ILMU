import { useState } from 'react';
import { bimRequest, type BimSentence, type Prediction } from '../services/bimRecognition';
import { LoadingIndicator } from './LoadingIndicator';

export function PhraseGroupEditor({ words, sentence, onSentence, onCancel }: { words: Prediction[]; sentence: BimSentence; onSentence: (sentence: BimSentence) => void; onCancel: () => void }) {
  const bodies = new Set(sentence.groups.flatMap(group => group.body_ids));
  const [assignments, setAssignments] = useState(() => {
    const queues = new Map<number, number[]>();
    sentence.groups.forEach((group, index) => [...group.body_ids, ...group.description_ids].forEach(id => queues.set(id, [...(queues.get(id) ?? []), index + 1])));
    return words.map(word => queues.get(Number(word.label))?.shift() ?? 1);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const count = Math.min(words.length, Math.max(2, words.filter(word => bodies.has(Number(word.label))).length + 1));
  const regenerate = async () => {
    setBusy(true); setError('');
    const groups = Array.from({ length: count }, (_, index) => ({
      body_ids: words.filter((word, i) => assignments[i] === index + 1 && bodies.has(Number(word.label))).map(word => Number(word.label)),
      description_ids: words.filter((word, i) => assignments[i] === index + 1 && !bodies.has(Number(word.label))).map(word => Number(word.label)),
    })).filter(group => group.body_ids.length || group.description_ids.length);
    try {
      const next = await bimRequest<BimSentence>('compose', { words: words.map(word => Number(word.label)), groups });
      if (next.status !== 'candidate') setError(next.clarification);
      else onSentence(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update sentence.'); }
    finally { setBusy(false); }
  };
  return <section className="phrase-group-review" aria-label="Review phrase relationships"><h3>Which words belong together?</h3>{sentence.clarification && <p role="status">{sentence.clarification}</p>}<div className="phrase-group-words">{words.map((word, index) => <label key={index}><span>{word.en} / {word.ms}</span><select aria-label={`Phrase for ${word.en} ${index + 1}`} disabled={busy} value={assignments[index]} onChange={event => setAssignments(value => value.map((assignment, i) => i === index ? Number(event.target.value) : assignment))}>{Array.from({ length: count }, (_, group) => <option key={group} value={group + 1}>Phrase {group + 1}</option>)}</select></label>)}</div>{error && <p role="alert">{error}</p>}{busy ? <LoadingIndicator label="Updating sentence…" compact/> : <div className="split-actions"><button className="secondary-wide" onClick={onCancel}>Record again</button><button className="big-dark-button" onClick={() => void regenerate()}>Review sentence</button></div>}</section>;
}
