import type { ReactNode } from 'react';
import { Check, RotateCcw, Pencil, TriangleAlert } from 'lucide-react';
import './confirmation.css';

export function TranslationConfirmation({ message, messageLabel = 'YOUR MESSAGE', subtitle, confidence, uncertain = false, disabled = false, retryLabel, onRetry, onConfirm, children, details, detailsLabel = 'See the word-group editor variant' }: {
  message: string; messageLabel?: string; subtitle: string; confidence?: number; uncertain?: boolean; disabled?: boolean;
  retryLabel: string; onRetry: () => void; onConfirm: () => void; children?: ReactNode; details?: ReactNode; detailsLabel?: string;
}) {
  const RetryIcon = retryLabel === 'Record again' ? RotateCcw : Pencil;
  return <div className="bim-workbench translation-confirmation">
    <h2>Is this what you mean?</h2>
    <section className="confirmation-message-card" aria-label="Translation result">
      <span className="confirmation-eyebrow">{messageLabel}</span>
      <p className="confirmation-sentence">{message}</p>
      <p className="confirmation-subtitle">{subtitle}</p>
      <span className="confirmation-caution" role="status"><TriangleAlert size={13}/>{uncertain ? 'Uncertain translation — check carefully' : 'Check the complete meaning before confirming'}</span>
      <small className="confirmation-confidence">{confidence === undefined ? 'Prototype translation · BIM review required' : `Model confidence: ${(confidence * 100).toFixed(1)}% · ${uncertain ? 'check carefully' : 'review required'}`}</small>
    </section>
    {children}
    <div className="confirmation-actions">
      <button onClick={onRetry}><RetryIcon size={15}/>{retryLabel}</button>
      <button className="bim-primary" disabled={disabled} onClick={onConfirm}><Check size={16}/>Yes, confirm</button>
    </div>
    {details && <details className="confirmation-details"><summary>{detailsLabel}</summary>{details}</details>}
  </div>;
}
