export type Prediction = { label: string; en: string; ms: string; confidence: number };
export type BimResult = {
  top_three: Prediction[]; low_confidence: boolean;
  all_top_three?: Prediction[];
  members: { architecture: string; top_three: Prediction[] }[];
  quality?: { groups: Record<string, { detection_percent: number | null }> };
};
export type LandmarkOverlay = { id?: string; points: [number, number][]; edges: [number, number][]; color: string }[];
export type BimSentence = { status: string; en: string; ms: string; clarification: string; groups: { body_ids: number[]; description_ids: number[] }[]; words: number[]; languageSource?: string; languageStatus?: string };
export type CaptureResponse = {
  positioned?: boolean;
  overlay?: LandmarkOverlay;
  needs_samples?: boolean;
  capture_range?: [number, number] | null;
  capture_ranges?: [number, number][];
  sentence?: BimSentence | null;
  done: boolean; state: string; inactivity: number; warning: string; reason: string;
  clips: number; incomplete: boolean; feedback?: string;
  outcomes: { clip: number; result?: BimResult; error?: string }[] | null;
  review: { timestamps: number[] }[];
};
export async function bimRequest<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(`/api/bim/${path}`, {
    signal: AbortSignal.timeout(path.split('?')[0].endsWith('/recognize') ? 120000 : 15000),
    method, headers: body instanceof Blob ? { 'Content-Type': body.type || 'image/png' } : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('Recognition service unavailable. Start the local BIM service and retry.'); }
  if (!response.ok) throw new Error(value.error || 'Recognition request failed');
  return value as T;
}
export const releaseCapture = (id: string) => { void fetch(`/api/bim/sessions/${id}`, { method: 'DELETE', keepalive: true }).catch(() => {}); };
