import { templates, type Template } from '../mock';

/** Exact local mock retrieval. `mockVideo` means simulated UI playback, not a validated asset. */
export function findExactTemplate(message: string): Template | null {
  return templates.find(template => template.text.toLocaleLowerCase() === message.trim().toLocaleLowerCase()) ?? null;
}

export function retrieveMockBimVideo(message: string, forceMissing = false): { template: Template | null; status: 'mock' | 'unavailable' } {
  const template = findExactTemplate(message);
  return { template, status: template?.mockVideo && !forceMissing ? 'mock' : 'unavailable' };
}
