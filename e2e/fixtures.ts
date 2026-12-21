import { test as base, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The tests' own `test`: it fails a test whose page logged an error, and, when
 * ORCHER_RECORD names a file, records every engine response the page got for
 * a preview build to answer from (src/lib/recorded-engine.ts).
 */
export const test = base.extend<{ consoleErrors: string[]; record: void }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));
      await use(errors);
      expect(errors, 'the page logged errors').toEqual([]);
    },
    { auto: true },
  ],
  record: [
    async ({ page }, use) => {
      const file = process.env.ORCHER_RECORD;
      if (!file) return use();
      const pending: Promise<void>[] = [];
      page.on('response', (res) => {
        const url = new URL(res.url());
        if (res.request().method() !== 'GET' || !url.pathname.startsWith('/api/v1/')) return;
        // A stream, such as a running run's log, has no one answer to record
        // and may never end: a preview shows the listed log instead
        if (res.headers()['content-type']?.startsWith('text/event-stream')) return;
        pending.push(
          res
            .text()
            .then((body) => recordResponse(file, recordingKey('GET', url), res.status(), body))
            .catch(() => {}),
        );
      });
      await use();
      await Promise.all(pending);
    },
    { auto: true },
  ],
});

export { expect };

/** As src/lib/recorded-engine.ts keys a request */
function recordingKey(method: string, url: URL): string {
  const query = [...url.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return `${method} ${url.pathname}${query ? `?${query}` : ''}`;
}

function recordResponse(file: string, key: string, status: number, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const recording = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { recordedAt: new Date().toISOString(), responses: {} };
  recording.responses[key] = { status, body };
  fs.writeFileSync(file, JSON.stringify(recording));
}

/** The views in the activity bar, top to bottom (src/app/page.tsx) */
const VIEWS = ['Namespaces', 'Workflows', 'Executions', 'Schedules', 'Workers', 'Releases', 'Batch Operations'] as const;
export type View = (typeof VIEWS)[number];

/**
 * Open a view from the activity bar. Its items carry their names only in a
 * tooltip, so the item is found by its place and checked by its tooltip.
 */
export async function openView(page: Page, view: View): Promise<void> {
  const item = page.locator('[data-state] > div[style*="width: 36px"]').nth(VIEWS.indexOf(view));
  await item.hover();
  await expect(page.getByRole('tooltip').first()).toHaveText(view);
  await item.click();
}

/** Choose an item of the settings menu, the gear below the views */
export async function openSettingsItem(page: Page, label: 'API keys' | 'Engine'): Promise<void> {
  const gear = page.locator('[data-state] > div[style*="width: 36px"]').nth(VIEWS.length);
  await gear.click();
  // The gear opens a menu, not a tooltip: its first item says it opened
  await expect(page.getByText('Preferences', { exact: true })).toBeVisible();
  await page.getByText(label, { exact: true }).click();
}

/** The dashboard, loaded and connected to its engine */
export async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
}
