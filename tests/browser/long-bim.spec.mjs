import { test, expect } from '@playwright/test';

for (const failedClip of [false, true]) {
  test(`six-sign recording reaches ${failedClip ? 'clip review then confirmation' : 'confirmation'} after conversion`, async ({ page }) => {
    const words = [
      { label: '28', en: 'fever', ms: 'demam', confidence: .9 },
      { label: '23', en: 'cough', ms: 'batuk', confidence: .9 },
      { label: '29', en: 'headache', ms: 'sakit kepala', confidence: .9 },
      { label: '30', en: 'stomach pain', ms: 'sakit perut', confidence: .9 },
      { label: '32', en: 'sore throat', ms: 'sakit tekak', confidence: .9 },
      { label: '38', en: 'tiredness', ms: 'penat', confidence: .9 },
    ];
    const sentence = { status: 'candidate', en: 'I have a fever, a cough, a headache, stomach pain, a sore throat and tiredness.', ms: 'Saya mengalami demam, batuk, sakit kepala, sakit perut, sakit tekak dan penat.', words: words.map(word => Number(word.label)), groups: [], clarification: '' };
    const outcomes = [];
    let samples = 0;
    await page.route('**/api/bim/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      let json = {};
      if (path.endsWith('/health')) json = { ready: true, service: 'suara-tangan-bim' };
      else if (path.endsWith('/sessions')) json = { id: 'long-test' };
      else if (path.endsWith('/preview')) json = { positioned: true };
      else if (path.endsWith('/frame')) {
        const done = Number(url.searchParams.get('time')) > .5;
        json = { done, positioned: true, clips: 6, incomplete: false, needs_samples: done,
          capture_ranges: Array.from({ length: 6 }, () => [.05, .4]) };
      } else if (path.endsWith('/sample')) samples++;
      else if (path.endsWith('/recognize')) {
        const index = Number(url.searchParams.get('clip'));
        outcomes.push(failedClip && index === 5 ? { clip: 6, error: 'No hand detected' }
          : { clip: index + 1, result: { top_three: [words[index]], low_confidence: false } });
        json = { outcomes };
      } else if (path.endsWith('/compose')) {
        json = failedClip && path.includes('/sessions/')
          ? { ...sentence, status: 'clarification', en: '', ms: '', words: [], clarification: 'A clip is unreadable. Correct or explicitly remove it before composing.' }
          : sentence;
        if (!path.includes('/sessions/')) expect(route.request().postDataJSON().words).toEqual([28, 23, 29, 30, 32]);
      }
      await route.fulfill({ json });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Translate BIM to text', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Start recording', exact: true }).click();
    if (failedClip) {
      await expect(page.getByRole('heading', { name: 'Review your recorded signs' })).toBeVisible({ timeout: 45000 });
      await expect(page.getByText(/6 signs were processed/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Review sentence', exact: true })).toBeDisabled();
      await page.getByRole('button', { name: 'Remove sign 6', exact: true }).click();
      await page.getByRole('button', { name: 'Review sentence', exact: true }).click();
    }
    await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible({ timeout: 45000 });
    expect(samples).toBe(384);
    await expect(page.getByRole('button', { name: 'Yes, confirm' })).toBeEnabled();
  });
}
