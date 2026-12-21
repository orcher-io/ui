import { test, expect, openDashboard, openView } from './fixtures';

// What needs a live engine, which a preview build has not: these run only
// against the seeded engine (e2e/seed/seed.py).

async function openRun(page: import('@playwright/test').Page, workflowId: string): Promise<void> {
  await openDashboard(page);
  await openView(page, 'Executions');
  await page.getByRole('textbox', { name: 'Search runs' }).fill(workflowId);
  await page.getByRole('cell', { name: workflowId, exact: true }).click();
  await page.getByText(/^Logs/).last().click();
}

test("a running run's log is live, and shows what it wrote so far", async ({ page }) => {
  await openRun(page, 'waiting-0');
  await expect(page.getByText(/^Live: new lines appear/)).toBeVisible();
  await expect(page.getByRole('log', { name: 'Run log' })).toContainText("Workflow 'waiting' execution started");
});

test("a finished run's log is not live", async ({ page }) => {
  await openRun(page, 'order-0');
  await expect(page.getByRole('log', { name: 'Run log' })).toContainText("Workflow 'order' execution started");
  await expect(page.getByText(/^Live: new lines appear/)).toHaveCount(0);
});
