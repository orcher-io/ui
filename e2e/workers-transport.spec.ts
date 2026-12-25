import { test, expect, openDashboard, openView } from './fixtures';
import type { Page } from '@playwright/test';

// How each worker gets its work. The seed worker polls, and the e2e engine
// image is older than the field, so the engine's worker list is served here:
// this runs only against a live engine, not on a preview build.

async function serveWorkers(page: Page) {
  const at = new Date().toISOString();
  const worker = (id: string, transport?: 'poll' | 'stream') => ({
    id, workerId: id, name: id, workerType: 'sdk', status: 'idle', healthStatus: 'healthy',
    maxConcurrentTasks: 10, currentTaskCount: 0, capabilities: [], tags: [],
    hostAddress: 'unknown', port: 0, metadata: { task_queue: 'e2e', ...(transport ? { transport } : {}) },
    ...(transport ? { transport } : {}), lastHeartbeat: at, createdAt: at,
  });
  const workers = [worker('streamer', 'stream'), worker('poller', 'poll'), worker('older')];
  await page.route('**/api/v1/workers?**', (route) =>
    route.fulfill({ json: { workers, total: workers.length } }));
}

test.beforeEach(async ({ page }) => {
  await openDashboard(page);
});

test('a stream worker is marked experimental, a polling one is not', async ({ page }) => {
  await serveWorkers(page);
  await openView(page, 'Workers');
  const row = (name: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
  await expect(row('streamer')).toContainText('Streamexperimental');
  await expect(row('poller')).toContainText('Polling');
  await expect(row('poller')).not.toContainText('experimental');
  // An engine that doesn't say leaves it blank
  await expect(row('older')).not.toContainText(/Polling|Stream/);
});
