# Contributing to swarmbench

`swarmbench` is an offline, reproducible harness for paired `1-agent vs N-agent`
coding evaluations on real git worktrees. Review standards prioritize
correctness, provenance clarity, deterministic verification, and zero-dependency
simplicity.

All participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
Report security vulnerabilities privately via
[.github/SECURITY.md](.github/SECURITY.md), never in public issues.

## Contributor Paths

Start at the lowest rung that fits your goal:

1. **Run and share a benchmark:** Scaffold a workspace with
   `node packages/cli/dist/index.js init my-eval`, run a paired evaluation on
   your own repo or a weekly challenge prompt, validate `result.json`, and post
   results using the
   [Benchmark Results Discussion form](.github/DISCUSSION_TEMPLATE/benchmark-results.yml).
2. **Submit a task YAML:** Copy a template from
   [`tasks/examples/`](tasks/examples/), validate it against
   `schemas/task.schema.json`, and open a task proposal in Discussions
   ([`task-proposal.yml`](.github/DISCUSSION_TEMPLATE/task-proposal.yml)) before
   opening a PR under `tasks/`.
3. **Add or refine a usage parser / adapter:** Extend
   `packages/core/src/adapters/usage-parsers.ts` and `UsageParserKindValues` in
   `packages/core/src/schema/enums.ts` with canonical token/cache normalization
   and unit tests in `tests/unit/pricing-and-conflicts.test.ts`.
4. **Core, CLI, or web UI improvements:** Pick a scoped `good first issue`,
   keep `apps/web` free of `node:*` imports, and pass `npm run verify`.

### `good first issue` Areas

- **Report renderers & attribution:** `packages/core/src/report/markdown.ts`,
  `packages/core/src/report/html.ts`, `packages/core/src/report/otel.ts`,
  `packages/core/src/report/swebench.ts`.
- **CLI UX & exports:** `packages/cli/src/commands/export.ts`,
  `packages/cli/src/commands/compare.ts`, `packages/cli/src/commands/validate.ts`.
- **Conflict taxonomy:** `MANIFEST_LOCKFILE_NAMES` and parser edge cases in
  `packages/core/src/git/conflict-parser.ts`.
- **Usage parser tests:** edge-case fixtures in
  `tests/unit/pricing-and-conflicts.test.ts` (for example, Codex
  `info.last_token_usage`, Gemini `thoughtsTokenCount` inclusion detection,
  Aider cache fields).
- **Dashboard ergonomics:** `apps/web/src/components/HeroSection.tsx` and
  `apps/web/src/components/ExportMenu.tsx`.
- **Docs & onboarding fixtures:** `fixtures/README.md` and
  `.github/ISSUE_TEMPLATE/benchmark_task.yml`.

## Local Setup

Requirements:

- Node.js `>= 22.0.0` (CI runs Node 24)
- Git `>= 2.40` (required for `git merge-tree --write-tree -z --merge-base`)

```bash
npm install
npm run build
npm run verify
```

### Windows & CRLF Notes

- If `git` is outside `PATH` (for example `C:\Program Files\Git\cmd\git.exe`),
  set `SWARMBENCH_GIT_BIN` or pass `--git-bin` to `swarmbench run`.
- PowerShell 5.1 does not support `&&` chaining; separate commands with `;` or
  run them on separate lines.
- Check `core.autocrlf` in target repos. `swarmbench` records `crlfWarning` in
  `manifest.json` when `core.autocrlf=true`, because mixed CRLF/LF line endings
  can create spurious diff and merge conflicts. Prefer LF line endings or a
  repo-local `.gitattributes`.
- On Windows paths approaching 260 characters, pass a short `--worktree-root`
  (for example `--worktree-root C:\sbw`) to `swarmbench run`.
- Set `SWARMBENCH_DEBUG=1` to print stack traces on CLI errors.

## Workspace Commands

| Command | Purpose |
| :--- | :--- |
| `npm run build` | Builds `@swarmbench/core`, `@swarmbench/cli`, then `@swarmbench/web`. |
| `npm run typecheck` | Runs strict `tsc --noEmit` across all workspaces. |
| `npm test` | Runs unit, statistical, security, and integration tests via Vitest. |
| `npm run test:security` | Runs `tests/security` only (injection, traversal, YAML DoS, XSS, env scrub). |
| `npm run schema:emit` | Regenerates Draft 2020-12 JSON Schemas into `schemas/*.schema.json`. |
| `npm run schema:check` | Fails if committed schemas drift from Zod definitions. |
| `npm run demo:emit` | Deterministically regenerates `data/demo/synthetic-suite.json`. |
| `npm run demo:check` | Fails if committed synthetic demo JSON drifts from the generator. |
| `npm run verify` | Runs `build`, `typecheck`, `schema:check`, `demo:check`, and `test`. |
| `npm run dev:web` | Starts the Vite dev server for `apps/web`. |

## Task Quality Checklist

New YAML tasks belong under `tasks/` and must conform to
`schemas/task.schema.json`. Templates in `tasks/examples/` use placeholder
`baseCommit: "0000000000000000000000000000000000000000"` and uncloned
`repoPath: "./repos/..."`; replace both for runnable tasks.

Required checklist for task PRs:

1. **Exact base commit:** Pin a 7-40 character hex SHA in `baseCommit` (never a
   branch name or tag).
2. **Valid coupling tag:** Choose one of `disjoint`, `shared-interface`,
   `hotspot`, `refactor`, or `read-heavy-audit`, and justify it briefly in the
   PR.
3. **No oracle leakage:** Do not embed solution patches, hidden assertion
   values, or post-commit identifiers inside `prompt` or non-oracle `subtasks`.
4. **Deterministic verifier:** Specify `command` and explicit `args` (no shell
   strings), `timeoutSec`, and `expectedExitCode`. Primary outcomes must be
   deterministic exit codes, never LLM-as-a-judge grades. Keep `envAllowlist`
   empty unless strictly required, and avoid unpinned network dependencies.
5. **Fairness disclosure:** State whether `budget-matched`, `unconstrained`, or
   `oracle-decomposition` applies. If `subtasks` are supplied, note that they
   are advisory hints for `oracle-decomposition` only.
6. **Repo cluster key:** Set `repoId` consistently across tasks from the same
   repository so repo-cluster bootstrap resampling accounts for correlation.
7. **Apache-2.0 / MIT-compatible upstream source:** Only commit tasks derived
   from Apache-2.0, MIT, BSD, ISC, or original fixture repositories, and record
   `metadata.sourceUrl`. Private or incompatible-license repos may be discussed
   in Discussions but must not be committed under `tasks/`.
8. **Contamination disclosure:** Document the `baseCommit` date, whether the
   target fix is a public PR/issue, and any overlap with public benchmarks.
9. **Line endings / Windows check:** Ensure task YAML uses LF endings and verify
   whether `verifier.command` runs cleanly on both POSIX and Windows (or note
   OS requirements in `metadata.description`).
10. **Schema validation:** Build first, then run:
    ```bash
    node packages/cli/dist/index.js validate tasks/<your-task>.yaml --kind task
    ```

## Usage Parsers & Pricing Table

When contributing a parser in `packages/core/src/adapters/usage-parsers.ts`:

- Separate `uncachedInputTokens`, `cacheReadInputTokens`,
  `cacheCreationInputTokens`, `outputTokens`, and `reasoningOutputTokens`.
- Set `reasoningIncludedInOutput` accurately so tokens and costs are never
  double-counted (Anthropic excludes cache tokens from `input_tokens`;
  OpenAI/Codex includes `cached_input_tokens` in `input_tokens` and reasoning
  in `output_tokens`).
- Mark client-reported USD totals as `costProvenance: "estimated"` with a short
  `costNote`. Leave unlisted models at `costUsd: null` and
  `costProvenance: "unknown"`; never invent fallback prices or coerce unknown
  costs to `$0`.
- When updating `data/pricing/default-pricing.json`, recompute the RFC 8785 JCS
  SHA-256 digest and verify with:
  ```bash
  node packages/cli/dist/index.js validate data/pricing/default-pricing.json --kind pricing
  ```

Note: `--allow-command-adapter` runs arbitrary host binaries and is disabled by
default. `swarmbench` is not an OS or container sandbox; run untrusted agents or
verifiers inside isolated containers or VMs.

## Weekly Benchmark Prompt

Each week, maintainers post a pinned benchmark prompt in
[GitHub Discussions](https://github.com/vitronium/swarmbench/discussions)
rotating across coupling modes (`disjoint` vs `hotspot`, cache-miss cost
accounting, semantic breaks after clean merges, and custom CLI adapters).

To participate, run the specified suite with `--provenance local-run` (or
`ci-verified` in GitHub Actions), validate the output JSON with
`node packages/cli/dist/index.js validate result.json --kind result`, and post
via the
[Benchmark Results template](.github/DISCUSSION_TEMPLATE/benchmark-results.yml).
Report all attempted trials (failures, conflicts, timeouts), include
`manifestHash`, and keep `underpowered` warnings visible when `N < 20` or
discordant pairs `< 10`.

## Data Integrity & Provenance Rules

- Never fabricate empirical measurements or mix synthetic runs into empirical
  aggregates.
- Any generated demo dataset must keep `provenance: "synthetic"` and a non-null
  `syntheticNotice`.
- Never hand-edit `data/demo/synthetic-suite.json` or `schemas/*.schema.json`;
  regenerate them with `npm run demo:emit` and `npm run schema:emit`.
- External results posted in Discussions must declare `provenance` as
  `local-run`, `ci-verified`, or `imported` and disclose contamination and
  incomplete pricing.

## Code & Security Expectations

- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `ci:`).
- Keep `packages/core/src/index.ts` free of `node:*` imports so `apps/web`
  bundles without polyfills.
- Never use `shell: true`, `exec`, or interpolated command strings. Pass binary
  and argv arrays directly to `spawn`.
- Never use `dangerouslySetInnerHTML` or unescaped HTML/XML/JSON-script
  interpolation.
- Avoid adding npm dependencies without justification; stats, SVG charts, and
  exporters are intentionally zero-dependency.
- Note that `swarmbench run --concurrency` supports only `1` (sequential
  execution) in v0.1.
- Before opening a PR, run `npm run verify` and include the exact command
  output summary in `.github/PULL_REQUEST_TEMPLATE.md`.
- If you reference `swarmbench` in a report or paper, see
  [CITATION.cff](CITATION.cff).
