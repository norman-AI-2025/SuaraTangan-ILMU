import { useState } from 'react';
import { bimRequest, type BimSentence, type Prediction } from '../services/bimRecognition';
import { PhraseGroupEditor } from './PhraseGroupEditor';
import type { PatientCandidate } from '../mock';

export function RecognitionReview({ review, onCandidate, onRetry }: {
  review: NonNullable<PatientCandidate['recognitionReview']>;
  onCandidate: (candidate: PatientCandidate) => void; onRetry: () => void;
}) {
  const [choices, setChoices] = useState<(Prediction | null)[]>(() => review.clips.map(clip => clip.alternatives[0] ?? null));
  const [removed, setRemoved] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(review.sentence.clarification);
  const [grouping, setGrouping] = useState<BimSentence | null>(null);
  const words = choices.filter((word, index): word is Prediction => !removed.includes(index) && word !== null);
  const confirmable = (sentence: BimSentence) => {
    const confidence = Math.min(...words.map(word => word.confidence));
    onCandidate({ text: `${sentence.en} / ${sentence.ms}`, confidence, source: 'model', status: 'candidate', uncertain: true,
      wordReview: { sentence, words } });
  };
  const compose = async () => {
    setBusy(true); setError('');
    try {
      const sentence = await bimRequest<BimSentence>('compose', { words: words.map(word => Number(word.label)) });
      if (sentence.status === 'candidate') confirmable(sentence);
      else if (sentence.status === 'clarification' && sentence.groups.length) setGrouping(sentence);
      else setError(sentence.clarification || 'These words cannot form a complete sentence. Correct the signs or record again.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not build the sentence.'); }
    finally { setBusy(false); }
  };
  if (grouping) return <div className="bim-workbench"><h2>Let’s check your signs</h2><PhraseGroupEditor words={words} sentence={grouping} onSentence={confirmable} onCancel={() => setGrouping(null)}/></div>;
  const unresolved = choices.some((word, index) => !removed.includes(index) && (!word || Number(word.label) >= 40));
  return <div className="bim-workbench">
    <h2>Review your recorded signs</h2>
    <p>{review.clips.length} signs were processed. Check each result before building your sentence. Nothing has been shared.</p>
    {error && <p role="alert">{error}</p>}
    <div className="phrase-group-words">{review.clips.map((clip, index) => <div key={index} className="bim-result">
      <strong>Sign {index + 1}{removed.includes(index) ? ' · removed' : ''}</strong>
      {clip.error && <p>Could not recognize this clip: {clip.error}</p>}
      {clip.alternatives.length > 0 ? <label>Recognized word <select aria-label={`Recognized word for sign ${index + 1}`} disabled={busy || removed.includes(index)} value={choices[index]?.label ?? ''}
        onChange={event => { const word = clip.alternatives.find(item => item.label === event.target.value) ?? null; setChoices(value => value.map((item, i) => i === index ? word : item)); }}>
        {clip.alternatives.map(word => <option key={word.label} value={word.label}>{word.en} / {word.ms}{Number(word.label) >= 40 ? ' · fixed sentence, record separately' : ''}</option>)}
      </select></label> : <p>Record again, or explicitly remove this clip to continue.</p>}
      <button disabled={busy} onClick={() => setRemoved(value => value.includes(index) ? value.filter(i => i !== index) : [...value, index])}>{removed.includes(index) ? 'Restore' : 'Remove'} sign {index + 1}</button>
    </div>)}</div>
    <div className="bim-live-controls"><button disabled={busy} onClick={onRetry}>Record again</button><button className="bim-primary" disabled={busy || !words.length || unresolved || words.length > 12} onClick={() => void compose()}>{busy ? 'Building sentence…' : 'Review sentence'}</button></div>
    {unresolved && <p>Resolve unreadable clips and fixed-sentence predictions before continuing.</p>}
    {words.length > 12 && <p>Review at most 12 words in one sentence.</p>}
  </div>;
}
