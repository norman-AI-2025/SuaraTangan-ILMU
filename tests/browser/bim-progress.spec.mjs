import { test, expect } from '@playwright/test';

test('BIM conversion displays visible progress through upload, recognition and composition without ILMU', async ({ page }) => {
  let samples = 0;
  const languageCalls = [];
  page.on('request', request => { if (request.url().includes('/api/bim/language/')) languageCalls.push(request.url()); });
  let allowRecognition;
  let allowComposition;
  const recognitionGate = new Promise(resolve => { allowRecognition = resolve; });
  const compositionGate = new Promise(resolve => { allowComposition = resolve; });
  await page.route('**/api/bim/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let json = {};
    if (path.endsWith('/health')) json = { ready: true, service: 'suara-tangan-bim' };
    else if (path.endsWith('/sessions')) json = { id: 'progress-test' };
    else if (path.endsWith('/preview')) json = { positioned: true };
    else if (path.endsWith('/frame')) {
      const time = Number(url.searchParams.get('time'));
      json = { done: time > .5, positioned: true, inactivity: 0, clips: 1, incomplete: false,
        needs_samples: time > .5, capture_ranges: [[.05, .4]] };
    } else if (path.endsWith('/sample')) {
      samples++;
      await new Promise(resolve => setTimeout(resolve, 8));
    } else if (path.endsWith('/recognize')) {
      await recognitionGate;
      json = { outcomes: [{ clip: 0, result: { top_three: [{ label: '28', en: 'fever', ms: 'demam', confidence: .9 }], low_confidence: false } }] };
    } else if (path.endsWith('/compose')) {
      await compositionGate;
      json = { status: 'candidate', en: 'I have a fever.', ms: 'Saya demam.', words: [28], groups: [], clarification: '' };
    }
    await route.fulfill({ json });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Translate BIM to text', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Start recording', exact: true }).click();
  const bar = page.getByRole('progressbar');
  await expect.poll(() => bar.getAttribute('aria-valuenow')).not.toBeNull();
  await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(5);
  const fill = await bar.locator('i').evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return { width: bounds.width, height: bounds.height, display: style.display, background: style.backgroundImage };
  });
  expect(fill.width).toBeGreaterThan(0);
  expect(fill.height).toBeGreaterThan(0);
  expect(fill.display).toBe('block');
  expect(fill.background).not.toBe('none');
  await expect(page.getByText(/Recognizing sign 1 of 1/)).toBeVisible();
  expect(samples).toBe(64);
  const uploadingComplete = Number(await bar.getAttribute('aria-valuenow'));
  allowRecognition();
  await expect(page.getByText(/Building your sentence/)).toBeVisible();
  expect(Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(uploadingComplete);
  allowComposition();
  await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible();
  await expect(bar).toHaveCount(0);
  expect(languageCalls).toEqual([]);
});
