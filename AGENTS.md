# AGENTS.md — Instructions for AI coding agents

> Read this file before making changes. It is the contract between XMCL
> maintainers and any coding agent working in this repository. General repo
> setup lives in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Pull Request requirements

- **UI changes require screenshots in the PR.** Any PR that changes visible UI
  (`xmcl-keystone-ui/**`, layouts, dialogs, badges, styles, or user-facing
  states) must include screenshot(s) of the changed UI in the PR description or
  a PR comment.
- **Do not commit screenshots to git.** Never add PNGs, `e2e/artifacts/`, or
  `.pr-screenshots/` to the PR diff. Host them in a public gist and embed their
  raw URLs:
  - From scratch E2E (`e2e/artifacts/screenshots/en/<slug>/`): run
    `scripts/post-screenshots.sh <spec-slug>`.
  - From `chrome-devtools` CLI (`take_screenshot`): host PNGs in a public gist
    (via `gh gist create --public` for text/README + git push with
    `gh auth git-credential`, since `gh gist create` rejects binary PNGs) and
    embed each file's `raw_url` in the PR body/comment.
- If the environment truly cannot launch a GUI (e.g. headless runner), state
  that explicitly in the PR instead of omitting screenshots silently.
- **Localize all shipped locales.** Any PR that adds, renames, or removes
  user-facing strings must update **every** locale file under
  `xmcl-keystone-ui/locales/*.yaml` (and `xmcl-electron-app/main/locales/` when
  applicable) with natural translations—do not rely on English fallback or
  leave non-English locales untranslated. Verify YAML/message compilation with
  `pnpm --prefix=xmcl-keystone-ui lint:i18n`.
- Run `pnpm check`, `pnpm lint`, and the narrowest relevant automated tests
  before opening or updating the PR.

## Validate in the real development app first

For UI behavior or Electron/main/preload/runtime integration, validate in the
actual launcher (`dev:main` + `dev:renderer`) via the official
`chrome-devtools` CLI (see `.github/skills/chrome-devtools-cli/SKILL.md`).
Do **not** use Chrome DevTools MCP tools, and do not write a scratch E2E spec
just for a one-time click-through.

- Reuse running `dev:main` / `dev:renderer` tasks; verify the page loads from
  `http://localhost:3000` (not `http://xmcl.runtime`).
- Treat `pnpm --prefix=xmcl-electron-app compile` as a production-bundle smoke
  step (`HAS_DEV_SERVER=false`); after running it, rebuild/restart `dev:main`
  before normal dev validation.
- Renderer changes hot-reload; after main/runtime changes, confirm
  `xmcl-electron-app/dist/index.js` rebuilt, restart **only** this repo's
  Electron process, reconnect the CLI, and rerun the workflow.
- Main-window viewport bounds (`xmcl-electron-app/main/defaultApp.ts`): test at
  `1200x720` (default) and `800x400` (minimum) when layout risk warrants it;
  never test mobile-like widths (e.g. `480px`).
- Preserve real user data: use uniquely named temporary resources and clean
  them up afterward. Report exercised routes/controls, key state transitions,
  logs, and cleanup.

## Scratch E2E (when repeatability or isolation is needed)

Use a gitignored scratch spec when a change needs repeatable/CI regression
coverage, isolated state, or multi-step automated screenshots (details in
[`e2e/README.md`](e2e/README.md)):

1. Check [`e2e/TESTIDS.md`](e2e/TESTIDS.md) first. If adding a new kebab-case
   `data-testid`, run `pnpm gen:testids` and commit the updated `e2e/TESTIDS.md`.
2. Copy `e2e/specs/scratch/EXAMPLE.spec.ts.example` to
   `e2e/specs/scratch/<feature>.spec.ts` (~50 lines max; prefer `getByTestId`,
   call `snap(launcher, step, caption)` at each key visual state).
3. Run:
   ```bash
   pnpm e2e:install --frozen-lockfile                # first time only
   pnpm --prefix=e2e exec playwright install ffmpeg  # recorder only; no browsers
   pnpm build:renderer && pnpm --prefix=xmcl-electron-app compile
   pnpm test:e2e:scratch                             # Linux: prefix xvfb-run --auto-servernum
   ```
4. Post screenshots with `scripts/post-screenshots.sh <spec-slug>`.

## Repository conventions

- Do not change shared compiler, build, lint, or workspace configuration
  (`tsconfig`, bundler, lint rules, package-manager policy) without explicit
  maintainer approval; prefer scoped workarounds or ask first.
- Dependency updates use `chore:` (not `fix:`).
- Do not modify `e2e/specs/ci/**` or `e2e/specs/showcase/**` for unrelated
  verification; use `e2e/specs/scratch/`.
