# swarmbench

[![CI](https://github.com/vitronium/swarmbench/actions/workflows/ci.yml/badge.svg)](https://github.com/vitronium/swarmbench/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/vitronium/swarmbench?style=flat)](https://github.com/vitronium/swarmbench/stargazers)

**Paired, reproducible `1-agent vs N-agent` software-engineering benchmarks on real git worktrees.**

> **Disambiguation:** This repository (`vitronium/swarmbench`) is an open-source TypeScript benchmark platform for paired single-agent vs multi-agent coding evaluations on real git worktrees, with merge-conflict taxonomy, semantic conflict checks, and Cost/Time Pareto analysis. It is **not** `ying1973/SwarmBench` ([arXiv:2608.30661](https://arxiv.org/abs/2608.30661), Python general LLM orchestrator benchmark) and **not** `x66ccff/swarmbench` ([arXiv:2505.04364](https://arxiv.org/abs/2505.04364), Python 2D-grid swarm dynamics benchmark).

![swarmbench overview banner — paired 1-agent vs N-agent coding benchmarks on real git worktrees with merge-conflict taxonomy, semantic conflict checks, and Cost/Time Pareto analysis](assets/social/github-social-preview.png)

*Banner summarizes synthetic demo capabilities (seed `20261219`). Not empirical measurements of any live model.*

**Live Dashboard:** [vitronium.github.io/swarmbench](https://vitronium.github.io/swarmbench/) *(published via `.github/workflows/pages.yml` once GitHub Pages is enabled in repository settings; browse locally anytime with `npm run dev:web`).*

## Thesis

Are multiple AI coding agents actually better than one?

Recent empirical studies find that multi-agent coding setups frequently trade coordination overhead, merge conflicts, and 2x-3x higher token bills for mixed or negative pass-rate gains on shared codebases. `swarmbench` gives teams and researchers a small, auditable TypeScript harness to test that question on their own repositories and tasks instead of relying on anecdotes.

## What You Get

- **Paired `1-agent vs N-agent` design:** Every configuration runs from the exact same `baseCommit` and is evaluated by the same deterministic post-merge verifier.
- **Isolated git worktrees + non-destructive merge checks:** Workers execute in detached worktrees with hooks disabled. Conflicts are detected via `git merge-tree --write-tree -z`, separating real source conflicts (`content`, `modify/delete`, `add/add`, `rename/delete`, `rename/rename`, `directory/file`) from lockfile-only noise.
- **Semantic conflict detection:** Catches silent breakage when `git merge-tree` exits `0` cleanly but the combined tree fails the post-merge verifier after workers claimed success or passed local branch checks.
- **Cost/Time Pareto tags:** Classifies each comparator as `multi-dominates`, `trade-off`, `single-dominates`, `tied`, or `inconclusive` using explicit pass-rate, cost, and wall-clock tolerances.
- **Small-N statistical rigor:** Computes Wilson 95% CIs, exact conditional and mid-p McNemar tests, Pratt Wilcoxon signed-rank tests, repo-cluster bootstrap intervals, and `pass@k` / `pass^k`, with explicit `underpowered` warnings whenever `N < 20` or discordant pairs `< 10`.
- **Offline, verifiable artifacts:** Emits RFC 8785 canonicalized SHA-256 manifests (`manifestHash` and timestamp-independent `contentHash`), Draft 2020-12 JSON Schemas, self-contained HTML/Markdown reports, JUnit XML, SWE-bench JSONL, and OpenTelemetry `gen_ai.*` JSONL.

## 30-Second Preview

![swarmbench 30-second walkthrough on simulated demo data (seed 20261219), moving from CLI comparison to coupling-filtered leaderboard and merge-tree exit code 1 conflict drill-down](assets/social/swarmbench-demo.gif)

*Silent 30-second preview showing the synthetic demo suite (`seed 20261219`, not empirical measurements). Full `1920×1080` MP4: [swarmbench-demo-30s.mp4](assets/social/swarmbench-demo-30s.mp4) · Subtitles: [swarmbench-demo.srt](assets/social/swarmbench-demo.srt) · Recording script: [growth/05-demo-video-script.md](growth/05-demo-video-script.md).*

## Quickstart

Requirements: Node.js `>= 22.0.0`, Git `>= 2.40` (required for `git merge-tree --merge-base`).

```bash
npm install
npm run build
npm run verify
```

Generate the deterministic synthetic demo dataset and render offline reports immediately:

```bash
node packages/cli/dist/index.js demo-data --out result.json
node packages/cli/dist/index.js report result.json \
  --out reports \
  --format all \
  --include-synthetic
```

Scaffold a starter evaluation workspace:

```bash
node packages/cli/dist/index.js init my-eval
```

To run the bundled offline fixture suite on real temporary git worktrees, initialize the local fixture repository first by following [fixtures/README.md](fixtures/README.md), then run:

```bash
node packages/cli/dist/index.js run fixtures/demo-suite.yaml --out .swarmbench/runs/fixture-demo
```

Export results to JUnit XML, SWE-bench JSONL, or OpenTelemetry `gen_ai.*` JSONL:

```bash
node packages/cli/dist/index.js export result.json --format swebench --out predictions.jsonl
```

Preview the static dashboard locally:

```bash
npm run dev:web
```

> **Safety note (`--allow-command-adapter`):** The `fixture` adapter replays local `.patch` files with zero network access and zero external agent execution. Running external coding-agent CLIs via the `command` adapter executes arbitrary host binaries and is disabled by default unless you explicitly pass `--allow-command-adapter`. Even when enabled, `swarmbench` spawns executables without a shell (`shell: false`), scrubs secrets with a default-deny env allowlist, and disables git hooks per command, but it is **not** a container or OS sandbox.

On Windows, if `git` is installed outside `PATH` (for example `C:\Program Files\Git\cmd\git.exe`), set `SWARMBENCH_GIT_BIN` or pass `--git-bin`.

## Synthetic Demo Snapshot

> **Disclaimer:** Every number and chart below comes from **synthetic demo data (seed `20261219`)** generated by `data/demo/synthetic-suite.json` (`fairnessMode: "budget-matched"`, `provenance: "synthetic"`, 15 tasks across 4 repos, 3 trials per config = 45 trials/config, 135 total). It uses illustrative rates (`costProvenance: "estimated"`) and is **intentionally underpowered** (`N = 15 < 20`, discordant pairs `< 10`) to demonstrate honest uncertainty warnings. These are **not** empirical measurements of any live model or agent CLI.

![Synthetic demo chart illustrating Simpson's paradox across task coupling classes — seed 20261219, not empirical measurements](assets/social/simpsons-paradox-card.png)

*Chart generated from synthetic demo data (seed `20261219`). Gains on `disjoint` tasks reverse on `shared-interface`, `hotspot`, and `refactor` tasks once merge and semantic conflicts appear.*

### Overall (`N = 15` tasks, 45 trials/config — `underpowered`)

| Config | Resolved Trials | Pass Rate (Wilson 95% CI) | Median Time | Tokens | Est. Cost | Text / Lockfile / Semantic Conflicts | vs Single Delta (95% CI) | McNemar (exact / mid-p) | Pareto Tag |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `single-agent` | 32/45 | 71.1% [56.6, 82.3] | 136.3 s | 4,954,931 | $12.33 | 0.0% / 0.0% / 0.0% | baseline | baseline | baseline |
| `multi-agent-2` | 29/45 | 64.4% [49.8, 76.8] | 119.1 s (1.14x) | 10,188,724 | $25.47 (2.07x) | 17.8% / 2.2% / 8.9% | -6.7 pp [-16.7, +5.6] | 0.125 / 0.063 | `inconclusive` |
| `multi-agent-3` | 23/45 | 51.1% [37.0, 65.0] | 158.7 s (0.86x) | 13,842,054 | $34.60 (2.81x) | 24.4% / 2.2% / 13.3% | -20.0 pp [-29.6, -5.6] | 0.008 / 0.004 | `single-dominates` |

### By Coupling Class (3 tasks / 9 trials per config — synthetic demo, seed `20261219`)

| Coupling Tag | `single-agent` | `multi-agent-2` (text / semantic conflict) | `multi-agent-3` (text / semantic conflict) |
| :--- | :--- | :--- | :--- |
| `disjoint` | 6/9 (67%) | 8/9 (89%, 0% / 0%) | 8/9 (89%, 0% / 0%) |
| `read-heavy-audit` | 6/9 (67%) | 7/9 (78%, 0% / 0%) | 6/9 (67%, 0% / 0%) |
| `refactor` | 6/9 (67%) | 6/9 (67%, 11% / 22%) | 4/9 (44%, 22% / 33%) |
| `shared-interface` | 7/9 (78%) | 5/9 (56%, 22% / 11%) | 3/9 (33%, 33% / 22%) |
| `hotspot` | 7/9 (78%) | 3/9 (33%, 56% / 11%) | 2/9 (22%, 67% / 11%) |

## Architecture Overview

Monorepo managed via npm workspaces (`"type": "module"`):

```text
swarmbench/
├── packages/
│   ├── core/          # @swarmbench/core
│   │                  #   "."      browser-safe schemas, stats, pricing, demo, report builders
│   │                  #   "./node" git worktrees, merge-tree parser, security, adapters, runner
│   └── cli/           # @swarmbench/cli (bin: swarmbench)
│                      #   init, validate, run, compare, report, schema, export, demo-data
├── apps/
│   └── web/           # @swarmbench/web (static React SPA for GitHub Pages)
├── assets/
│   └── social/        # Social preview banner and Simpson's paradox demo card
├── data/
│   ├── pricing/       # Versioned PricingTable JSON with SHA-256 digest
│   └── demo/          # Deterministically generated synthetic-suite.json
├── schemas/           # Generated Draft 2020-12 JSON Schemas
├── tasks/examples/    # Example YAML task specs across all five coupling tags
├── fixtures/          # Fixture suite template, setup guide, and .patch samples
├── tests/             # Unit, security, and git integration test suites
└── docs/              # ARCHITECTURE.md, DESIGN_SYSTEM.md, and comparisons/
```

Dependency flow is strictly acyclic: `apps/web` consumes only the browser-safe `@swarmbench/core` entrypoint (zero `node:*` imports), and `@swarmbench/cli` consumes `@swarmbench/core` and `@swarmbench/core/node`. The statistics engine, PRNG, SVG chart builders, env scrubber, and exporters use zero extra npm dependencies. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details.

## Methodology Summary

- **Fairness modes:** Every suite declares `budget-matched`, `unconstrained`, or `oracle-decomposition` explicitly. Baseline configs must have `agentCount: 1`.
- **Coupling taxonomy:** Tasks are tagged `disjoint`, `shared-interface`, `hotspot`, `refactor`, or `read-heavy-audit` to surface Simpson's paradox where multi-agent gains on disjoint edits can reverse on coupled files.
- **Intervals and paired tests:**
  - Single-config pass rates use **Wilson 95% confidence intervals** (never Wald).
  - Paired binary outcomes use **McNemar's test** with exact conditional binomial and Lancaster mid-p values.
  - Paired wall-clock deltas use **Wilcoxon signed-rank with Pratt zero handling** (exact permutation for `n_eff <= 20`, tie-corrected normal approximation otherwise).
  - Pass-rate deltas use deterministic `mulberry32` percentile bootstrap (`10,000` iterations); when multiple tasks share a `repoId`, resampling happens at the **repo-cluster** level.
  - Repeated-trial metrics report overflow-safe **`pass@k`** and **`pass^k`**.
- **Provenance labeling:** Results carry `synthetic`, `local-run`, `ci-verified`, or `imported`. Demo data always embeds `syntheticNotice` and is excluded from empirical comparisons unless `--include-synthetic` is passed.
- **Token and cache billing guard:** Canonical `TokenUsage` separates `uncachedInputTokens`, `cacheReadInputTokens`, `cacheCreationInputTokens`, `outputTokens`, and `reasoningOutputTokens` with `reasoningIncludedInOutput` so Anthropic-style (cache excluded from `input_tokens`) and OpenAI/Codex-style (cache included in `input_tokens`, reasoning included in `output_tokens`) logs are never double-counted. Client-reported costs (for example Claude Code `total_cost_usd`) are marked `costProvenance: "estimated"`, and unlisted models stay `costUsd: null` with `costProvenance: "unknown"`.

## Comparisons

`swarmbench` complements rather than replaces established coding and LLM evaluation tools:

| Tool | Primary Strength | Paired `1 vs N` Git Worktrees | Merge-Tree + Semantic Conflict Taxonomy | Built-in Paired Stats & Pareto Tags | Runtime / License | Detailed Comparison |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CooperBench** | 652 curated PR-based multi-agent collaboration tasks across 12 repos / 4 languages | Research duo vs solo protocol | Focuses on coordination, comms & VCS friction | Research paper reporting | Python / MIT | [vs CooperBench](docs/comparisons/vs-cooperbench.md) |
| **SWE-bench** | Real GitHub issue resolution in Docker (Full, Lite, Verified, Multimodal) | Single unified patch per issue | Out of scope | Leaderboard resolution rates | Python + Docker / MIT | [vs SWE-bench](docs/comparisons/vs-swebench.md) |
| **Promptfoo** | Prompt, RAG & LLM app evals, LLM-as-judge assertions, automated red teaming | Out of scope | Out of scope | Comparison matrices & assertion pass rates | TypeScript / MIT | [vs Promptfoo](docs/comparisons/vs-promptfoo.md) |
| **Terminal-Bench & Harbor** | End-to-end containerized terminal tasks, cloud scaling, RL/SFT rollouts | General agent harness | Not centered on `merge-tree` taxonomy | Resolution rate w/ 95% CIs, cost & tokens | Python + Containers / Apache-2.0 | [vs Terminal-Bench & Harbor](docs/comparisons/vs-terminal-bench.md) |
| **swarmbench** | Local bring-your-own-repo paired `1 vs N` harness & offline reporting | Core primitive | Core primitive | Core primitive (Wilson, McNemar, Wilcoxon, bootstrap, Pareto) | TypeScript + Git / Apache-2.0 | — |

## Contributing / Submit a Task

Contributions of reproducible YAML benchmark tasks, adapters, and statistical tests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, data-integrity rules, and PR expectations.

To propose or submit a new task:

1. Start from an example under [tasks/examples/](tasks/examples/) (one example per coupling tag) or open a [Benchmark Task issue](.github/ISSUE_TEMPLATE/benchmark_task.yml).
2. Pin a 7-40 character `baseCommit` SHA, assign a `coupling` tag and `repoId`, and declare a deterministic verifier (`command` + `args` array, no shell strings).
3. Validate locally before opening a PR:

```bash
node packages/cli/dist/index.js validate tasks/<your-task>.yaml --kind task
```

## What swarmbench Is Not (v0.1 Anti-Goals)

- Not a public crowd leaderboard, hosted SaaS, database, or auth system.
- Not a multi-agent orchestration framework (agents run via external CLIs or offline fixtures).
- Not an LLM-as-a-judge evaluator (primary outcome is deterministic verifier exit code plus git merge status).
- Not a direct-HTTP coding agent loop.
- Not a sandbox for untrusted code execution (use containers/VMs when running untrusted repos or agents).
- Never mixes unattributed synthetic data into empirical aggregates.

## References

- **CooperBench:** Khatua, Zhu, Yang et al., *CooperBench: Why Coding Agents Cannot be Your Teammates Yet* — [arXiv:2601.13295](https://arxiv.org/abs/2601.13295)
- **MAST:** Cemri, Zaharia, Gonzalez, Stoica et al., *Why Do Multi-Agent LLM Systems Fail?* — [arXiv:2503.13657](https://arxiv.org/abs/2503.13657)
- **Scaling Agent Systems:** *Towards a Science of Scaling Agent Systems* — [arXiv:2512.08296](https://arxiv.org/abs/2512.08296)
- **What Do Additional Agents Buy?:** Luyten, Duggal, Pfister, van der Schaar, Yoon, *What Do Additional Agents Buy? A Controlled Comparison of Single- & Multi-Agent Systems* — [arXiv:2612.28759](https://arxiv.org/abs/2612.28759)
- **Statistical Error Bars:** Evan Miller, *Adding Error Bars to Evals: A Statistical Approach to Language Model Evaluations* — [arXiv:2411.00640](https://arxiv.org/abs/2411.00640)
- **McNemar mid-p:** Fagerland, Lydersen, Laake (2013), *The McNemar test for binary matched-pairs data: mid-p and asymptotic are better than exact conditional*, BMC Medical Research Methodology — [doi:10.1186/1471-2288-13-91](https://doi.org/10.1186/1471-2288-13-91)
- **`pass@k`:** Chen et al. (2021), *Evaluating Large Language Models Trained on Code* — [arXiv:2107.03374](https://arxiv.org/abs/2107.03374)
- **`pass^k`:** Yao et al. (2024), *tau-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains* — [arXiv:2406.12045](https://arxiv.org/abs/2406.12045)

## License

Licensed under the [Apache License 2.0](LICENSE). See [CITATION.cff](CITATION.cff) for citation metadata.
