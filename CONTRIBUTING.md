# Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an
issue first so the approach can be agreed before you write it. Issues labelled
[good first issue](https://github.com/orcher-io/ui/labels/good%20first%20issue)
are a good place to start.

## Set up

You need Node.js 22 or later, [pnpm](https://pnpm.io/installation), and an
engine to point the dashboard at. The
[quickstart](https://github.com/orcher-io/quickstart) starts one with
`docker compose up -d --wait`, and its examples give you workflows to look at.

```bash
git clone https://github.com/orcher-io/ui.git
cd ui
pnpm install
ORCHER_ENGINE_URL=http://localhost:8080 pnpm dev   # http://localhost:3000
```

`pnpm dev` proxies `/api/v1` to the engine, so the page behaves as if the
engine served it.

## Check a change

These are the checks CI runs on every pull request:

```bash
pnpm exec tsc --noEmit -p .   # typecheck
pnpm build                    # static build into out/
```

The build also checks the licence of every package in the bundle. A new
dependency whose licence is not on `ALLOWED_LICENSES` in `next.config.js` fails
it; say so in the pull request rather than adding the licence to the list.

## Browser tests

The `Browser tests` workflow runs the dashboard against a real engine. It starts
the engine and Postgres from `e2e/docker-compose.yml`, seeds runs with
`e2e/seed/seed.py` (completed, failed after retries, fan-out, waiting on a timer,
and one stuck on a queue nobody polls), then runs the Playwright tests in `e2e/`.
A test fails on any console error the page logs.

To run them yourself, with the engine and seed worker running and `pnpm dev`
pointed at the engine:

```bash
docker compose -f e2e/docker-compose.yml up -d --wait
python -m venv .venv && .venv/bin/pip install -r e2e/seed/requirements.txt
.venv/bin/python e2e/seed/seed.py worker &   # keep it running
.venv/bin/python e2e/seed/seed.py start
ORCHER_ENGINE_URL=http://localhost:8080 pnpm dev &
pnpm exec playwright install chromium
pnpm test:e2e
```

## Previews with recorded data

`pnpm preview:record` runs the tests and saves every engine response the pages
asked for to `preview/recording.json`. `pnpm preview:build` then builds a static
dashboard that answers from that file instead of an engine, into `preview/site`.
Times in it move forward to the moment the page is opened, and actions such as
cancel or reset answer that there is no engine to reach. CI uploads the site as
the `preview-site` artifact, so a reviewer can try a change without running
anything.

## Where things are

- `src/plugins/` holds the pages, one directory per area of the dashboard.
- `src/hooks/` holds the data hooks. They request `/api/*` through `apiFetch`
  in `src/lib/api-transport.ts`.
- `src/lib/engine-routes.ts` answers those requests in the browser by calling
  the engine's REST API.

The shell around the pages (the window manager, explorer, header and settings)
comes from [Workbench](https://github.com/orcher-io/workbench). To change both
at once, point `WORKBENCH_DIR` at a checkout and its sources replace the npm
packages:

```bash
git clone https://github.com/orcher-io/workbench.git ../workbench
(cd ../workbench && pnpm install)
WORKBENCH_DIR=../workbench pnpm dev
```

## Pull requests

Keep a pull request to one change. A change that needs something new from the
engine's REST API starts as an issue on
[orcher-io/orcher](https://github.com/orcher-io/orcher).

Pull requests are squash-merged, so the title becomes the commit message on
`main`. Write it as a [Conventional
Commit](https://www.conventionalcommits.org), `type: description` or
`type(scope): description`, with one of `feat`, `fix`, `perf`, `docs`,
`refactor`, `test`, `build`, `ci`, `style`, `chore` or `revert`, and `!` before
the colon for a breaking change. For example, `fix(workflows): keep the filter
when a run opens`. The `pr-title` check fails any other title; edit the title
and it runs again.

Agent attribution is not accepted: a commit or pull request description that
credits a coding agent, through a co-author trailer, an agent's bot account as
author or committer, or a "Generated with" footer, fails the
`agent-attribution` check.
