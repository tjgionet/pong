// Contract: tests for J-1 scaffold criteria.
// No application module imports needed; these tests check repository-level artefacts
// (package.json, tsconfig.json, playwright.config.ts) and the ability to open the
// game's HTML entry point in a real browser.

import { test, expect } from '@playwright/test';

// J-1#2: A Playwright browser test suite is configured and can open the game's
// HTML entry point in a real browser.
test('Playwright opens the game HTML entry point in a real browser [J-1#2]', async ({ page }) => {
  const response = await page.goto('/');
  await page.screenshot({ path: 'test-results/J-1-entry-point.png' });

  // The server must respond successfully (2xx) for the game's root page.
  expect(
    response?.status(),
    'HTTP response for / must be 2xx'
  ).toBeLessThan(300);

  // The page must have an HTML document element visible in the browser.
  await expect(page.locator('html'), 'html element must be present').toBeVisible({ timeout: 10_000 });
});
