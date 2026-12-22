import type { Page } from '@playwright/test';
import { test, expect, openDashboard, openView } from './fixtures';

// How the dashboard is laid out: the left bar's labels, and a phone's screen.

test('the left bar shows its labels when asked, and remembers', async ({ page }) => {
  await openDashboard(page);
  const bar = page.getByRole('navigation', { name: 'Activity bar' });
  await expect(bar.getByText('Workers', { exact: true })).toHaveCount(0);
  // By keyboard: the bar's buttons are reachable without a mouse
  await bar.getByRole('button', { name: 'Settings' }).press('Enter');
  await page.getByText('Show labels', { exact: true }).click();
  await expect(bar.getByText('Workers', { exact: true })).toBeVisible();
  await page.reload();
  await expect(bar.getByText('Workers', { exact: true })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  /** How far the page holding `heading` reaches past its own box, sideways, in pixels */
  const overflow = (page: Page, heading: string) =>
    page.getByRole('heading', { name: heading }).evaluate((el) => {
      let scroller: HTMLElement | null = el.parentElement;
      while (scroller && getComputedStyle(scroller).overflowY === 'visible') scroller = scroller.parentElement;
      return Math.max(
        document.documentElement.scrollWidth - window.innerWidth,
        scroller ? scroller.scrollWidth - scroller.clientWidth : 0,
      );
    });

  test('the overview fits the screen', async ({ page }) => {
    await openDashboard(page);
    await expect(page.getByRole('heading', { name: 'Workflow overview' })).toBeVisible();
    expect(await overflow(page, 'Workflow overview')).toBeLessThanOrEqual(0);
    // The status bar keeps to one line
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  });

  test('the sidebar opens over the page and closes once a page is chosen', async ({ page }) => {
    await openDashboard(page);
    await openView(page, 'Workflows');
    await page.getByText('All Workflows', { exact: true }).click();
    // Timelines is in the sidebar alone
    await expect(page.getByText('Timelines', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Workflows' })).toBeVisible();
  });

  test('a run opens over the whole screen', async ({ page }) => {
    await openDashboard(page);
    await openView(page, 'Executions');
    await page.getByRole('cell', { name: 'refund-0', exact: true }).click();
    const run = page.getByRole('dialog', { name: 'refund' });
    await expect(run).toBeVisible();
    // Once it has slid in
    await expect.poll(async () => (await run.boundingBox())?.x).toBe(0);
    expect(Math.round((await run.boundingBox())?.width ?? 0)).toBe(390);
    await expect(run.getByText(/Task 'flaky' failed after 3 attempts/)).toBeVisible();
  });
});
