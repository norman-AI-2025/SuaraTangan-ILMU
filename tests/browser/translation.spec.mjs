import { test, expect } from '@playwright/test';
import { assets, catalogue } from '../../engine/text-to-bim/playback.mjs';

async function workbench(page) {
  await page.goto('/frontend-design-ILMU/index.html');
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorText"]').click();
  await expect(page.getByRole('heading', { name: 'Text to BIM', exact: true })).toBeVisible();
}

test('local translation, explicit review and real multi-clip playback', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await workbench(page);
  await page.getByLabel('Message to translate into BIM').fill('I have a fever.');
  await page.getByRole('button', { name: 'Review message' }).click();
  await page.getByText('See BIM signs and translation details', { exact: true }).click();
  await expect(page.locator('.bim-gloss')).toHaveText('SAYADEMAM');
  await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible();
  await expect(page.getByLabel('Message to translate into BIM')).toHaveCount(0);
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.getByRole('heading', { name: 'BIM video playback' })).toBeVisible();
  const video = page.locator('.avatar-player video');
  await expect.poll(() => video.evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeGreaterThan(0);
  // Advance the real decoder near the end, then let the ended event drive sequencing.
  await video.evaluate(el => { el.currentTime = el.duration - 0.05; });
  await expect(page.locator('.avatar-caption')).toHaveText('DEMAM · 2 / 2');
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => video.evaluate(el => el.paused)).toBe(true);
  await page.getByRole('button', { name: 'Back to confirmation' }).click();
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'No, edit message' }).click();
  await page.getByLabel('Message to translate into BIM').fill('I have a fever for three days.');
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.getByText(/Missing clips: HARI/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yes, confirm' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('custom doctor message opens confirmation then plays the opening clip', async ({ page }) => {
  await workbench(page);
  await expect(page.getByLabel('Suggested doctor messages')).toHaveCount(0);
  await page.getByLabel('Message to translate into BIM').fill('Hello, what hurts?');
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible();
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.locator('.avatar-caption')).toHaveText('HELLO-AWAK-SAKIT-APA · 1 / 1');
  await expect.poll(() => page.locator('.avatar-player video').evaluate(el => el.currentTime)).toBeGreaterThan(0);
});

test('all 69 avatar assets load and decode in the browser', async ({ page }) => {
  await workbench(page);
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="quick"]').click();
  await expect(page.locator('.bim-asset-grid button')).toHaveCount(69);
  await page.getByPlaceholder('Search English, Malay or a number…').fill('thank you');
  await page.locator('.bim-asset-grid button').click();
  await expect(page.locator('.avatar-caption')).toHaveText('TERIMA-KASIH · 1 / 1');
  const failures = await page.evaluate(async files => {
    const failures = [];
    for (const file of files) {
      const ok = await new Promise(resolve => {
        const el = document.createElement('video');
        const timeout = setTimeout(() => finish(false), 7000);
        const finish = value => { clearTimeout(timeout); el.removeAttribute('src'); el.load(); resolve(value); };
        el.onloadeddata = () => { el.onloadeddata = null; finish(el.videoWidth > 0); };
        el.onerror = () => { el.onerror = null; finish(false); };
        el.preload = 'auto'; el.muted = true;
        el.src = '/3D_avatar/v2/' + encodeURIComponent(file);
      });
      if (!ok) failures.push(file);
    }
    return failures;
  }, assets.map(asset => asset.file));
  expect(failures).toEqual([]);
});

test('ILMU match is a reviewed proposal, and input edits invalidate it', async ({ page }) => {
  const entry = catalogue.find(item => item.result.gloss.join(' ') === 'SAYA DEMAM');
  await page.route('**/api/bim/language/status', route => route.fulfill({ json: { configured: true, model: 'test' } }));
  await page.route('**/api/bim/language/match', route => route.fulfill({ json: { id: entry.id, status: 'matched' } }));
  await workbench(page);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByLabel('Message to translate into BIM').fill('I am running a temperature.');
  await page.getByRole('button', { name: 'Review message' }).click();
  await page.getByText('See BIM signs and translation details', { exact: true }).click();
  await expect(page.getByText(/ILMU SUGGESTION/)).toBeVisible();
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'No, edit message' }).click();
  await page.getByLabel('Message to translate into BIM').fill('I have a fever for three days.');
  await expect(page.locator('.bim-result')).toHaveCount(0);
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.getByText(/Missing clips: HARI/)).toBeVisible();
});

test('failed video loading stops the sequence and never skips the missing sign', async ({ page }) => {
  await page.route('**/3D_avatar/v2/Additional-BIM-saya.mp4*', route => route.request().resourceType() === 'media' ? route.abort() : route.continue());
  await workbench(page);
  await page.getByLabel('Message to translate into BIM').fill('I have a fever.');
  await page.getByRole('button', { name: 'Review message' }).click();
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.getByText(/Could not load I/)).toBeVisible();
  await expect(page.locator('.avatar-caption')).toHaveText('SAYA · 1 / 2');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test('BIM-to-text connects to the real local service and releases camera on navigation', async ({ page }) => {
  await page.goto('/frontend-design-ILMU/index.html');
  await page.getByRole('button', { name: 'Translate BIM to text', exact: true }).click();
  await expect(page.getByText('Ready to record your signs.')).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toBeEnabled();
  await page.evaluate(() => { window.testCamera = document.querySelector('.capture-source').srcObject; });
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorText"]').click();
  await expect.poll(() => page.evaluate(() => window.testCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
});

test('the main URL serves the ILMU frontend without the mock switcher', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'A clearer way to communicate.' })).toBeVisible();
  await expect(page.locator('#demoToggle')).toHaveCount(0);
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorText"]').click();
  await expect(page.getByRole('heading', { name: 'Text to BIM', exact: true })).toBeVisible();
});

test('confirmation populates history and closing clears both messages and draft', async ({ page }) => {
  await workbench(page);
  await page.getByLabel('Message to translate into BIM').fill('Thank you.');
  await page.getByRole('button', { name: 'Review message' }).click();
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="history"]').click();
  await expect(page.getByText('No confirmed messages yet.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Return to conversation' }).click();
  await expect(page.getByLabel('Message to translate into BIM')).toHaveValue('Thank you.');
  await page.getByRole('button', { name: 'Review message' }).click();
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.getByRole('button', { name: 'Start patient response', exact: true })).toBeVisible();
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="history"]').click();
  await expect(page.locator('.history-item')).toHaveCount(1);
  await page.getByRole('button', { name: 'Review and replay BIM', exact: true }).click();
  await expect(page.getByLabel('Message to translate into BIM')).toHaveValue('thank you');
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('#endFromRail').click();
  await page.getByRole('button', { name: 'Close and clear', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'A clearer way to communicate.' })).toBeVisible();
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorText"]').click();
  await expect(page.getByLabel('Message to translate into BIM')).toHaveValue('');
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="history"]').click();
  await expect(page.getByText('No confirmed messages yet.', { exact: true })).toBeVisible();
});

test('voice navigation uses real speech UI and quick navigation opens the actual library', async ({ page }) => {
  await page.goto('/');
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorVoice"]').click();
  await expect(page.getByRole('button', { name: 'Start speaking', exact: true })).toBeVisible();
  await expect(page.locator('.speaking-globe video')).toHaveAttribute('src', /speaking-globe/);
  await expect(page.getByLabel('Message to translate into BIM')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch to text input', exact: true })).toBeVisible();
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="quick"]').click();
  await expect(page.getByRole('heading', { name: 'Avatar library', exact: true })).toBeVisible();
  await expect(page.locator('.bim-asset-grid button')).toHaveCount(69);
});

test('text icon switches to a focused composer and submission requires confirmation', async ({ page }) => {
  await page.goto('/');
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorVoice"]').click();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByText(/Prototype preview\. Avatar meanings/)).toHaveCount(0);
  await expect(page.getByLabel('Message to translate into BIM')).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch to text input', exact: true }).click();
  const input = page.getByLabel('Message to translate into BIM');
  await expect(input).toBeFocused();
  await expect(page.getByRole('button', { name: 'Review message' })).toBeDisabled();
  await input.fill('Hello, what hurts?');
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible();
  await expect(input).toHaveCount(0);
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.getByRole('heading', { name: 'BIM video playback' })).toBeVisible();
});

test('speech completion automatically opens confirmation without auto-playing', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { this.onresult?.({ results: [[{ transcript: 'Hello, what hurts?', isFinal: true }]] }); }
      stop() {}
      abort() {}
    };
  });
  await page.goto('/');
  if (await page.locator('#railOpen').isVisible()) await page.locator('#railOpen').click();
  await page.locator('[data-nav="doctorVoice"]').click();
  await page.getByRole('button', { name: 'Start speaking', exact: true }).click();
  await expect(page.locator('.voice-draft')).toHaveText('Hello, what hurts?');
  await page.getByRole('button', { name: 'Stop speaking', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible();
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'No, edit message' }).click();
  await expect(page.getByLabel('Message to translate into BIM')).toHaveValue('Hello, what hurts?');
});

test('ILMU composes a custom connector sentence with real clips after confirmation', async ({ page }) => {
  await page.route('**/api/bim/language/compose', route => route.fulfill({ json: {
    status: 'composed', gloss: ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'BEDAH'],
    meaning: 'I need an x-ray and surgery.', missing: [],
  } }));
  await workbench(page);
  await page.getByLabel('Message to translate into BIM').fill('I need an x-ray and surgery.');
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you mean?' })).toBeVisible();
  await page.getByText('See BIM signs and translation details', { exact: true }).click();
  await expect(page.locator('.bim-gloss')).toHaveText('SAYAPERLUSINAR-XDANBEDAH');
  await expect(page.getByText(/ILMU SUGGESTION/)).toBeVisible();
  await expect(page.locator('.avatar-player')).toHaveCount(0);
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.locator('.avatar-caption')).toHaveText('SAYA · 1 / 5');
  await expect.poll(() => page.locator('.avatar-player video').evaluate(el => el.currentTime)).toBeGreaterThan(0);
});

test('a model cannot drop a quantity or turn a doctor message into a different meaning', async ({ page }) => {
  await page.route('**/api/bim/language/compose', route => route.fulfill({ json: {
    status: 'composed', gloss: ['SAYA', 'PERLU', 'PIL'],
    meaning: 'I need pills.', missing: [],
  } }));
  await workbench(page);
  await page.getByLabel('Message to translate into BIM').fill('I need two pills today.');
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.getByText(/could not preserve every source detail/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yes, confirm' })).toBeDisabled();
  await expect(page.locator('.avatar-player')).toHaveCount(0);
});

test('a literal list can play verified clips without adopting an invented subject', async ({ page }) => {
  await page.route('**/api/bim/language/compose', route => route.fulfill({ json: {
    status: 'composed', gloss: ['SINAR-X', 'DAN', 'DEMAM'],
    meaning: 'I have an x-ray and fever.', missing: [],
  } }));
  await workbench(page);
  await page.getByLabel('Message to translate into BIM').fill('x-ray and fever');
  await page.getByRole('button', { name: 'Review message' }).click();
  await expect(page.locator('.confirmation-sentence')).toHaveText('x-ray and fever');
  await expect(page.getByRole('button', { name: 'Yes, confirm' })).toBeEnabled();
  await page.getByRole('button', { name: 'Yes, confirm' }).click();
  await expect(page.locator('.avatar-caption')).toHaveText('SINAR-X · 1 / 3');
  await expect.poll(() => page.locator('.avatar-player video').evaluate(el => el.currentTime)).toBeGreaterThan(0);
});
