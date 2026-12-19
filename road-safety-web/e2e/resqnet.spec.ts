import { expect, test } from '@playwright/test';

async function enterAppFromLaunchIntro(page: import('@playwright/test').Page) {
  const skipBtn = page.getByRole('button', { name: /Skip to Portal/i });
  if (await skipBtn.isVisible().catch(() => false)) {
    await skipBtn.click();
  }
}

test.describe('ResQNet End-to-End Emergency Flows', () => {
  test('1. Instant SOS without login + offline/3G media upload retry', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('dialog', { name: /ResQNet emergency portal launch/i }),
    ).toBeVisible();
    await enterAppFromLaunchIntro(page);

    await page.getByRole('button', { name: /Trigger Emergency SOS/i }).click();
    await expect(page.getByText(/SOS Live — Help Has Been Alerted/i)).toBeVisible();

    await page.getByRole('button', { name: /Victims Trapped/i }).click();
    await page.getByRole('button', { name: /Send Scene Details/i }).click();
    await expect(
      page.getByText(/Triage severity updated to HIGH/i),
    ).toBeVisible();

    await page.getByLabel(/Simulate 3G drop/i).check();
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'accident-clip.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('mock-video-bytes'),
    });

    await expect(page.getByRole('button', { name: /Retry Upload/i })).toBeVisible({
      timeout: 8000,
    });
    await page.getByRole('button', { name: /Retry Upload/i }).click();
    await expect(page.getByText(/UPLOADED/i)).toBeVisible({ timeout: 8000 });
  });

  test('2. Ambulance alert -> Accept -> 409 Conflict race simulation', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAppFromLaunchIntro(page);
    await page.getByRole('button', { name: /Trigger Emergency SOS/i }).click();
    await expect(page.getByText(/SOS Live — Help Has Been Alerted/i)).toBeVisible();

    await page.getByRole('link', { name: /^Responder$/i }).click();
    await page.getByRole('button', { name: /Ambulance KA-01-EM-1081/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Simulate Rival Claim \(Test 409\)/i }).click();

    await expect(
      page.getByText(/Another unit has already accepted this case/i),
    ).toBeVisible();
  });

  test('3. Live status progression (DISPATCHED -> RESOLVED) + Ops <2 grid warning', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAppFromLaunchIntro(page);
    await page.getByRole('button', { name: /Trigger Emergency SOS/i }).click();
    await expect(page.getByText(/SOS Live — Help Has Been Alerted/i)).toBeVisible();

    await page.getByRole('link', { name: /^Responder$/i }).click();
    await page.getByRole('button', { name: /Ambulance KA-01-EM-1081/i }).click();
    await page.getByRole('button', { name: /Accept Incident/i }).click();

    await expect(page.getByText(/Active Dispatch Mission/i)).toBeVisible();
    await page.getByRole('button', { name: /Mark EN ROUTE/i }).click();
    await page.getByRole('button', { name: /Mark ARRIVED ON SCENE/i }).click();
    await page.getByRole('button', { name: /Mark TRANSPORTING/i }).click();
    await page.getByRole('button', { name: /Mark RESOLVED/i }).click();
    await expect(page.getByText(/Incident resolved/i)).toBeVisible();

    await page.getByRole('link', { name: /Control Room/i }).click();
    await expect(
      page.getByText(/Coverage Alert: \d+ Grid Zone\(s\) Below Minimum 2 Available Ambulances/i),
    ).toBeVisible();

    await page.getByRole('button', { name: /Model Optimization/i }).click();
    await expect(page.getByText(/Corridor ETA Prediction Models/i)).toBeVisible();
  });
});
