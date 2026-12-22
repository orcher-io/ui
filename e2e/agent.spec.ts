import { test, expect, openDashboard, openView, type View } from './fixtures';

/**
 * The Agent tab, on a sample agent run served in place of a seeded run's
 * journal: a model call that is retried, two tool calls it asks for, and the
 * model call that answers. The seed has no agent of its own until the SDKs
 * can record usage.
 */

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64');
const t0 = Date.parse('2026-12-22T12:00:00Z');
const at = (ms: number) => new Date(t0 + ms).toISOString();

function sampleJournal() {
  const entries: { eventId: number; eventType: string; timestamp: string; payload: unknown }[] = [];
  const ev = (eventType: string, ms: number, payload: unknown) =>
    entries.push({ eventId: entries.length + 1, eventType, timestamp: at(ms), payload });
  const llm = { kind: 'model_call', provider: 'anthropic', model: 'claude-sonnet-5-6' };
  const system = 'You are a support agent. Look up the order before answering.';
  const user = { role: 'user', content: 'Where is my order 4471?' };
  const asked = {
    role: 'assistant',
    content: [
      { type: 'text', text: 'Let me check the order.' },
      { type: 'tool_use', id: 'tu_1', name: 'get_order', input: { order_id: '4471' } },
      { type: 'tool_use', id: 'tu_2', name: 'track_shipment', input: { order_id: '4471' } },
    ],
  };
  const order = { id: '4471', status: 'shipped', items: ['Desk lamp'] };
  const ship = { carrier: 'PostNord', status: 'held at depot' };

  ev('WorkflowExecutionStarted', 0, 'agent');
  ev('TaskScheduled', 5, { task_id: 'call-1', task_type: 'llm.messages', llm, input: { input: 200, value: { system, messages: [user] } } });
  ev('TaskStarted', 10, { task_id: 'call-1' });
  ev('TaskFailed', 600, { task_id: 'call-1', duration_ms: 590, execution_attempt: 1, message: 'Overloaded (529)' });
  ev('TaskCompleted', 2500, {
    task_id: 'call-1', duration_ms: 1850, execution_attempt: 2, result: b64(asked),
    usage: { input_tokens: 412, output_tokens: 96, finish_reason: 'tool_use', cost_micros: 2676, currency: 'USD' },
  });
  for (const [id, name, ms, dur, result] of [
    ['tool-1', 'get_order', 2530, 310, order],
    ['tool-2', 'track_shipment', 2535, 1240, ship],
  ] as const) {
    ev('TaskScheduled', ms, { task_id: id, task_type: `tools.${name}`, llm: { kind: 'tool_call', tool_name: name, parent_step_id: 'call-1' }, input: { input: 20, value: { order_id: '4471' } } });
    ev('TaskStarted', ms + 10, { task_id: id });
    ev('TaskCompleted', ms + 10 + dur, { task_id: id, duration_ms: dur, execution_attempt: 1, result: b64(result) });
  }
  const answer = { role: 'assistant', content: [{ type: 'text', text: 'Your order shipped; PostNord is holding it at the depot.' }] };
  ev('TaskScheduled', 3800, {
    task_id: 'call-2', task_type: 'llm.messages', llm,
    input: { input: 900, value: { system, messages: [user, asked, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: JSON.stringify(order) }] }] } },
  });
  ev('TaskStarted', 3810, { task_id: 'call-2' });
  ev('TaskCompleted', 6010, {
    task_id: 'call-2', duration_ms: 2200, execution_attempt: 1, result: b64(answer),
    usage: { input_tokens: 1318, output_tokens: 71, finish_reason: 'end_turn', cost_micros: 5019, currency: 'USD' },
  });
  ev('WorkflowExecutionCompleted', 6030, {});
  return { entries, total: entries.length };
}

test('an agent run opens on its steps, with tokens, cost and the answer', async ({ page }) => {
  await page.route('**/api/v1/executions/*/journal**', (route) => route.fulfill({ json: sampleJournal() }));
  await openDashboard(page);
  await openView(page, 'Workflows' as View);
  await page.getByText('All Workflows', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Search runs' }).fill('order-0');
  await page.getByRole('cell', { name: 'order-0', exact: true }).click();

  // The Agent tab comes first, with the run's totals
  const totals = page.getByRole('list', { name: 'Agent totals' });
  await expect(totals).toContainText('1,897 tokens');
  await expect(totals).toContainText('$0.0077');

  // One row per step in order; the answer is open and reads as text
  const answer = page.getByRole('row', { name: /^Answer/ });
  await expect(answer).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Your order shipped; PostNord is holding it at the depot.')).toBeVisible();
  await expect(page.getByRole('row', { name: /^Model call/ })).toContainText('2 attempts');

  // A tool's row opens to its arguments and result
  await page.getByRole('row', { name: 'Tool call get_order' }).click();
  await expect(page.getByText('Desk lamp')).toBeVisible();
});
