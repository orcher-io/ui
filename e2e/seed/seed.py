"""The runs the browser tests look at, on a real engine.

    python seed.py worker   # serve the `e2e` queue until stopped
    python seed.py start    # start the runs, and wait until the finite ones end

Each kind of run is one state the dashboard has to show:

- order-N:    completes, after a task and a two-second timer
- refund-N:   fails, its task failing all three attempts
- fanout-N:   completes, after twenty tasks run side by side
- waiting-N:  keeps running, on a two-hour timer
- stuck-0:    keeps running, on a queue no worker polls

Workflow ids are fixed, so the tests can name them. Starting them again on an
engine that has them already starts nothing new.
"""

import asyncio
import os
import sys
from datetime import timedelta

from orcher import (
    Client,
    ClientConfig,
    RetryPolicy,
    TaskContext,
    Worker,
    WorkflowContext,
    task,
    workflow,
)

URL = os.environ.get("ORCHER_URL", "http://localhost:50051")
QUEUE = "e2e"
UNPOLLED_QUEUE = "nobody-polls"

ORDERS, REFUNDS, FANOUTS, WAITING = 25, 5, 3, 4


@task(name="charge")
async def charge(ctx: TaskContext, order_id: str) -> str:
    await asyncio.sleep(0.2)
    return f"charged {order_id}"


@task(name="flaky", retry_policy=RetryPolicy(max_attempts=3))
async def flaky(ctx: TaskContext, order_id: str) -> str:
    raise RuntimeError(f"payment gateway refused {order_id}")


@task(name="step")
async def step(ctx: TaskContext, i: int) -> int:
    await asyncio.sleep(0.05)
    return i * 2


@workflow(name="order")
async def order(ctx: WorkflowContext, order_id: str) -> str:
    charged = await ctx.execute_task(charge, order_id=order_id)
    await ctx.sleep(timedelta(seconds=2))
    return charged


@workflow(name="refund")
async def refund(ctx: WorkflowContext, order_id: str) -> str:
    return await ctx.execute_task(flaky, order_id=order_id)


@workflow(name="fanout")
async def fanout(ctx: WorkflowContext, n: int) -> int:
    results = await asyncio.gather(*[ctx.execute_task(step, i=i) for i in range(n)])
    return sum(results)


@workflow(name="waiting")
async def waiting(ctx: WorkflowContext, order_id: str) -> str:
    await ctx.sleep(timedelta(hours=2))
    return "done"


async def start() -> None:
    runs = (
        [("order", QUEUE, f"order-{i}", (f"order-{i}",)) for i in range(ORDERS)]
        + [("refund", QUEUE, f"refund-{i}", (f"refund-{i}",)) for i in range(REFUNDS)]
        + [("fanout", QUEUE, f"fanout-{i}", (20,)) for i in range(FANOUTS)]
        + [("waiting", QUEUE, f"waiting-{i}", (f"waiting-{i}",)) for i in range(WAITING)]
        + [("order", UNPOLLED_QUEUE, "stuck-0", ("stuck-0",))]
    )
    async with Client(ClientConfig(server_url=URL)) as client:
        finite = []
        for name, queue, workflow_id, args in runs:
            try:
                handle = await client.start_workflow(
                    name, task_queue=queue, workflow_id=workflow_id, args=args
                )
            except Exception as e:  # already started by an earlier seed
                print(f"{workflow_id}: not started ({e})", flush=True)
                continue
            if name in ("order", "refund", "fanout") and queue == QUEUE:
                finite.append(handle)
        for handle in finite:
            try:
                await handle.result(timeout=120)
            except Exception:
                pass  # the refunds fail, as they should
    print(f"seeded: {len(runs)} runs", flush=True)


async def work() -> None:
    worker = (
        Worker.builder()
        .server_url(URL)
        .namespace("default")
        .task_queue(QUEUE)
        .build()
    )
    await worker.run()


if __name__ == "__main__":
    asyncio.run(start() if sys.argv[1:] == ["start"] else work())
