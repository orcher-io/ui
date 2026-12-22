import { test, expect, openDashboard, openView } from './fixtures';
import type { Page } from '@playwright/test';

async function openWorkflowList(page: Page): Promise<void> {
  await openDashboard(page);
  await openView(page, 'Workflows');
  await page.getByText('All Workflows', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workflows' })).toBeVisible();
}

test('a first visit opens on the overview, which counts the seeded runs', async ({ page }) => {
  await openDashboard(page);
  await expect(page.getByText('Welcome to Orcher')).toHaveCount(0);
  // The labels are capitalised by their style, not in the text
  await expect(page.getByText('Total', { exact: true }).locator('..')).toContainText('38');
  await expect(page.getByText('Failed', { exact: true }).first().locator('..')).toContainText('5');
  const statuses = page.getByRole('list', { name: 'Runs by status' });
  await expect(statuses.getByRole('listitem').filter({ hasText: 'Failed' })).toContainText('5');
});

test('search finds a run by its workflow id', async ({ page }) => {
  await openWorkflowList(page);
  await page.getByRole('textbox', { name: 'Search runs' }).fill('refund-3');
  await expect(page.getByRole('cell', { name: 'refund-3' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'order-1', exact: true })).toHaveCount(0);
});

test('a failed run shows its error, its task and its attempts', async ({ page }) => {
  await openWorkflowList(page);
  await page.getByRole('cell', { name: 'refund-0', exact: true }).click();
  await expect(page.getByText(/Task 'flaky' failed after 3 attempts/)).toBeVisible();
  await expect(page.getByRole('cell', { name: 'flaky' })).toBeVisible();
  // Each failed attempt, with its error, without opening the task
  for (const attempt of [1, 2, 3]) {
    const row = page.getByRole('row', { name: `Attempt ${attempt} of flaky` });
    await expect(row).toContainText('RuntimeError: payment gateway refused refund-0');
    await expect(row).toContainText(/\d+ms/);
  }
  // Each tab of the run opens: the fixture fails the test on any page error
  for (const tab of ['Timeline', 'Graph', 'Journal', 'Logs']) {
    await page.getByText(new RegExp(`^${tab}`)).last().click();
  }
});

test('a run on a queue no worker polls shows as running, with no start', async ({ page }) => {
  await openWorkflowList(page);
  await page.getByRole('cell', { name: 'stuck-0', exact: true }).click();
  await expect(page.getByText('nobody-polls').last()).toBeVisible();
  await expect(page.getByText('RUNNING', { exact: true })).toBeVisible();
});

test('a run on a queue no worker polls says no worker has taken it', async ({ page }) => {
  await openWorkflowList(page);
  await page.getByRole('cell', { name: 'stuck-0', exact: true }).click();
  await expect(page.getByRole('status', { name: 'What this run waits on' })).toContainText(
    'Not started yet: no worker has taken it from queue nobody-polls, and no worker has polled that queue in the last minute.',
  );
});

test('a run on a timer says when the timer fires', async ({ page }) => {
  await openWorkflowList(page);
  await page.getByRole('cell', { name: 'waiting-0', exact: true }).click();
  await expect(page.getByRole('status', { name: 'What this run waits on' })).toContainText(
    /Timer timer-0 fires in \d/,
  );
});

test('a finished run waits on nothing', async ({ page }) => {
  await openWorkflowList(page);
  await page.getByRole('cell', { name: 'refund-0', exact: true }).click();
  await expect(page.getByText('FAILED', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'What this run waits on' })).toHaveCount(0);
});
