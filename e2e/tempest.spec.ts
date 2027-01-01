import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// LIVE_URL runs the same checks against a deployed copy. SHOTS chooses where the screenshots go.
const URL = process.env.LIVE_URL ?? './';
const SHOTS = process.env.SHOTS ?? 'shots';
const GPU = process.env.GPU === '1';
/** Software rendering shows a few frames a second, so it only has to prove that things happen. */
const SETTLE = GPU ? 7000 : 3000;
const PATIENCE = { timeout: GPU ? 30_000 : 240_000 };

const SEAS = [
  { name: 'Golden Glass', force: 1, low: 0.05, high: 0.8 },
  { name: 'Trade Winds', force: 5, low: 1.5, high: 4 },
  { name: 'North Sea Gale', force: 9, low: 6, high: 13 },
  { name: 'Category-5 Hurricane', force: 12, low: 11, high: 20 },
];

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  problems = [];
  page.on('console', (m) => {
    // Chromium reports its own slow readbacks (screenshots) as warnings.
    if (['error', 'warning'].includes(m.type()) && !/GPU stall due to ReadPixels/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`page: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`http ${r.status()}: ${r.url()}`));
  await page.goto(URL);
  await expect(page.locator('#t-hs')).not.toBeEmpty(PATIENCE);
});

test.afterEach(async ({ page }) => {
  await expect(page.locator('#failure')).toBeHidden();
  expect(problems).toEqual([]);
});

const value = async (page: Page, id: string): Promise<number> => Number((await page.locator(`#t-${id}`).getAttribute('data-value')) || NaN);

async function expectFinite(page: Page): Promise<void> {
  for (const id of ['beaufort', 'hs', 'tp', 'wind', 'speed', 'heading', 'pitch', 'roll', 'heave', 'throttle', 'fps']) {
    expect(Number.isFinite(await value(page, id)), id).toBe(true);
  }
  expect(Math.abs(await value(page, 'pitch'))).toBeLessThan(60);
  expect(Math.abs(await value(page, 'roll'))).toBeLessThan(75);
}

/** Takes a screenshot and checks that the sea half of it holds a picture. */
async function shoot(page: Page, name: string): Promise<void> {
  const png = await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 180_000 });
  const shades = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const c = canvas.getContext('2d')!;
    c.drawImage(image, 0, 0);
    const { data: p } = c.getImageData(image.width * 0.3, image.height * 0.6, image.width * 0.6, image.height * 0.25);
    const seen = new Set<number>();
    for (let i = 0; i < p.length; i += 4) seen.add((p[i]! >> 2) * 4096 + (p[i + 1]! >> 2) * 64 + (p[i + 2]! >> 2));
    return seen.size;
  }, png.toString('base64'));
  expect(shades, `${name} is not blank`).toBeGreaterThan(60);
}

test('all four seas, from glass to hurricane', async ({ page }) => {
  for (const [i, sea] of SEAS.entries()) {
    const button = page.getByRole('button', { name: sea.name });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => value(page, 'beaufort'), PATIENCE).toBeCloseTo(sea.force, 0);
    await expect.poll(async () => { const hs = await value(page, 'hs'); return hs > sea.low && hs < sea.high; }, PATIENCE).toBe(true);
    await page.waitForTimeout(SETTLE);
    await expectFinite(page);
    if (GPU) expect(await value(page, 'fps')).toBeGreaterThan(55);
    await shoot(page, `${i + 1}-${sea.name.toLowerCase().replace(/\W+/g, '-')}`);
  }
});

test('every vessel answers the throttle and the helm', async ({ page }) => {
  for (const [name, sea] of [['Destroyer', 2], ['Yacht', 2], ['Helicopter', 4]] as const) {
    await page.keyboard.press(`Digit${sea}`);
    const button = page.getByRole('button', { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(500);
    const speed = await value(page, 'speed');
    const heading = await value(page, 'heading');
    await page.keyboard.down('KeyW');
    await expect.poll(() => value(page, 'throttle'), PATIENCE).toBeGreaterThan(60);
    await expect.poll(() => value(page, 'speed'), PATIENCE).toBeGreaterThan(speed + 1);
    if (GPU) await page.waitForTimeout(15_000);
    await page.keyboard.down('KeyD');
    const turned = async (): Promise<number> => (((await value(page, 'heading')) - heading + 540) % 360) - 180;
    await expect.poll(turned, PATIENCE).toBeGreaterThan(5);
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    await expectFinite(page);
    await shoot(page, `5-${name.toLowerCase()}-under-way`);
  }
});

test('cameras, photo mode and the PNG', async ({ page }) => {
  for (const view of ['Orbit', 'Bridge', 'Chase']) {
    await page.getByRole('button', { name: view }).click();
    await expect(page.getByRole('button', { name: view })).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(SETTLE / 3);
    await shoot(page, `6-${view.toLowerCase()}`);
  }
  await page.getByRole('button', { name: 'Photo' }).click();
  await expect(page.locator('#hud')).toBeHidden();
  const download = page.waitForEvent('download', PATIENCE);
  await page.getByRole('button', { name: 'Save PNG' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^tempest-force-\d+\.png$/);
  await file.saveAs(`${SHOTS}/7-saved.png`);
  const bytes = readFileSync(`${SHOTS}/7-saved.png`);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.length).toBeGreaterThan(20_000);
  await shoot(page, '7-photo-mode');
  await page.keyboard.press('Escape');
  await expect(page.locator('#hud')).toBeVisible();
});

test('the sliders move the sea, and detail can change', async ({ page }) => {
  await page.getByRole('button', { name: 'Tune' }).click();
  const before = await value(page, 'hs');
  await page.locator('#s-wind').fill('40');
  await expect.poll(() => value(page, 'hs'), PATIENCE).toBeGreaterThan(before + 2);
  await shoot(page, '8-tune');
  const other = (await page.locator('#s-detail').inputValue()) === 'high' ? 'low' : 'high';
  await page.locator('#s-detail').selectOption(other);
  await page.waitForTimeout(SETTLE);
  await expectFinite(page);
  await shoot(page, `8-detail-${other}`);
  await page.keyboard.press('KeyM');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the controls fit and the pad steers', async ({ page }) => {
    await page.waitForTimeout(SETTLE / 2);
    await expect(page.locator('#pad')).toBeVisible();
    // The page clips what does not fit, so measure the buttons. The dock scrolls sideways on purpose.
    for (const button of await page.locator('#corner button, #pad button:visible').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    const up = (await page.getByRole('button', { name: 'Throttle up' }).boundingBox())!;
    const before = await value(page, 'throttle');
    await page.mouse.move(up.x + 10, up.y + 10);
    await page.mouse.down();
    await expect.poll(() => value(page, 'throttle'), PATIENCE).toBeGreaterThan(before + 10);
    await page.mouse.up();
    await shoot(page, '9-phone');
    await page.getByRole('button', { name: 'Tune' }).click();
    await shoot(page, '9-phone-tune');
  });
});
