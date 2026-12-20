import {
  hasSyntheticData,
  SYNTHETIC_LABEL,
  type BenchmarkResult,
  type ConfigAggregateStats,
  type PairedComparisonStats,
} from "../schema/index.js";
import { renderConflictStackedSvg, renderDumbbellSvg, renderParetoSvg } from "./charts-svg.js";
import { escapeHtml } from "./escape.js";

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtP(p: number): string {
  return p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`;
}

function fmtDeltaPp(d: number): string {
  const rawPp = d * 100;
  const pp = Math.abs(rawPp) < 0.05 ? 0 : rawPp;
  const sign = pp > 0 ? "+" : pp < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(pp).toFixed(1)} pp`;
}

function fmtMult(v: number | null): string {
  return v === null ? "N/A" : `${v.toFixed(2)}×`;
}

function fmtUsd(v: number | null): string {
  if (v === null) {
    return "N/A";
  }
  if (v > 0 && v < 0.01) {
    return `$${v.toFixed(4)}`;
  }
  return `$${v.toFixed(2)}`;
}

const REPORT_CSS = `
:root {
  color-scheme: light;
  --bg-canvas: #f6f8fa;
  --bg-paper: #ffffff;
  --bg-subtle: #f0f3f6;
  --bg-inset: #e8edf2;
  --border-subtle: #e1e6ec;
  --border-default: #c8d1da;
  --border-strong: #8c97a4;
  --ink-primary: #111418;
  --ink-secondary: #3d4752;
  --ink-muted: #57606a;
  --ink-faint: #6e7781;
  --ink-link: #0b5394;
  --color-pass: #145c39;
  --color-pass-soft: #e6f2ec;
  --color-fail: #9e2329;
  --color-fail-soft: #f9e8e9;
  --color-conflict: #8f4700;
  --color-conflict-soft: #fbf0e3;
  --color-semantic: #7d1d34;
  --color-semantic-soft: #f6e6ea;
  --color-lockfile: #4a5568;
  --color-lockfile-soft: #edf0f4;
  --color-timeout: #6b4c1e;
  --color-timeout-soft: #f4efe6;
  --synth-bg: #fdf6e4;
  --synth-border: #c9922b;
  --synth-ink: #7a4500;
  --series-single: #334155;
  --series-multi-2: #0d6166;
  --series-multi-3: #8a3f12;
  --coupling-disjoint: #0d6166;
  --coupling-shared-interface: #2f5597;
  --coupling-hotspot: #9e2329;
  --coupling-refactor: #6b4c1e;
  --coupling-read-heavy-audit: #4a5568;
  --font-sans: "IBM Plex Sans", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: "IBM Plex Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg-canvas);
  color: var(--ink-primary);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.55;
}
.banner {
  background: var(--synth-bg);
  border-bottom: 1px solid var(--synth-border);
  color: var(--synth-ink);
  padding: 10px 24px;
  font-weight: 600;
  font-size: 13px;
}
.container {
  max-width: 1240px;
  margin: 0 auto;
  padding: 24px;
}
header.report-header {
  border-bottom: 1px solid var(--border-default);
  padding-bottom: 16px;
  margin-bottom: 24px;
}
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 8px; letter-spacing: -0.02em; }
h2 { font-size: 18px; line-height: 1.3; margin: 28px 0 12px; letter-spacing: -0.015em; }
h3 { font-size: 14px; line-height: 1.4; margin: 0 0 8px; }
p { margin: 0 0 10px; color: var(--ink-secondary); }
.disambig { font-size: 12px; color: var(--ink-muted); }
.notice {
  background: var(--bg-paper);
  border: 1px solid var(--border-default);
  border-left: 3px solid var(--color-conflict);
  border-radius: 4px;
  padding: 10px 14px;
  margin: 16px 0;
  font-size: 13px;
  color: var(--ink-secondary);
}
.panel {
  background: var(--bg-paper);
  border: 1px solid var(--border-default);
  border-radius: 6px;
  padding: 16px;
  margin-bottom: 20px;
}
.table-wrap { overflow-x: auto; }
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
th, td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border-subtle);
  text-align: left;
  white-space: nowrap;
}
th {
  background: var(--bg-subtle);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ink-muted);
  border-bottom: 1px solid var(--border-strong);
}
td.num, th.num {
  text-align: right;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums lining-nums;
}
.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums lining-nums;
}
.tag {
  display: inline-block;
  border: 1px solid var(--border-default);
  border-radius: 2px;
  padding: 1px 6px;
  font-size: 11px;
  font-family: var(--font-mono);
  background: var(--bg-subtle);
  color: var(--ink-secondary);
}
.tag-pass { background: var(--color-pass-soft); color: var(--color-pass); border-color: var(--color-pass); }
.tag-fail { background: var(--color-fail-soft); color: var(--color-fail); border-color: var(--color-fail); }
.tag-conflict { background: var(--color-conflict-soft); color: var(--color-conflict); border-color: var(--color-conflict); }
.charts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 16px;
}
footer.report-footer {
  margin-top: 32px;
  padding-top: 16px;
  border-top: 1px solid var(--border-default);
  font-size: 12px;
  color: var(--ink-muted);
}
code { font-family: var(--font-mono); font-size: 12px; background: var(--bg-subtle); padding: 1px 4px; border-radius: 2px; }
@media print {
  body { background: #ffffff; }
  .panel { break-inside: avoid; }
}
`;

function renderLeaderboardRow(
  agg: ConfigAggregateStats,
  cmp: PairedComparisonStats | undefined,
): string {
  const rate = agg.passRate
    ? `${fmtPct(agg.passRate.estimate)} [${(agg.passRate.lower * 100).toFixed(1)}, ${(agg.passRate.upper * 100).toFixed(1)}]`
    : "N/A";
  const delta = cmp ? fmtDeltaPp(cmp.passRateDelta) : "—";
  const disc = cmp ? `+${cmp.mcnemar.multiOnlyPass} / \u2212${cmp.mcnemar.singleOnlyPass}` : "—";
  const pVal = cmp ? fmtP(cmp.mcnemar.exactP) : "—";
  const speedup = cmp ? fmtMult(cmp.wallClockSpeedup) : "1.00×";
  const tokMult = cmp ? fmtMult(cmp.tokenMultiplier) : "1.00×";
  const pareto = cmp ? cmp.paretoTag : "baseline";
  return `<tr>
    <td><strong>${escapeHtml(agg.label)}</strong> <span class="tag">${escapeHtml(agg.strategy)} · N=${agg.agentCount}</span></td>
    <td class="num">${escapeHtml(rate)}</td>
    <td class="num">${agg.resolvedTrials}/${agg.totalTrials}</td>
    <td class="num">${escapeHtml(delta)}</td>
    <td class="num">${escapeHtml(disc)}</td>
    <td class="num">${escapeHtml(pVal)}</td>
    <td class="num">${escapeHtml(speedup)}</td>
    <td class="num">${escapeHtml(tokMult)}</td>
    <td class="num">${escapeHtml(fmtUsd(agg.costPerResolvedTaskUsd))}</td>
    <td class="num">${fmtPct(agg.textConflictRate)}</td>
    <td class="num">${fmtPct(agg.semanticConflictRate)}</td>
    <td><span class="tag">${escapeHtml(pareto)}</span></td>
  </tr>`;
}

export function renderHtmlReport(result: BenchmarkResult): string {
  const isSynth = hasSyntheticData(result);
  const banner = isSynth
    ? `<div class="banner" role="alert">${escapeHtml(result.syntheticNotice?.syntheticLabel ?? SYNTHETIC_LABEL)} — seed ${result.manifest.seed}. Do not treat as live model measurements.</div>`
    : "";

  const underpowered = result.aggregates.underpowered
    ? `<div class="notice"><strong>Underpowered slice:</strong> ${result.aggregates.totalTasks} paired tasks (${escapeHtml(result.aggregates.underpoweredReasons.join(", "))}). Do not treat point estimates as conclusive.</div>`
    : "";

  const leaderboardRows = result.aggregates.byConfig
    .map((agg) => {
      const cmp = result.aggregates.comparisonsVsBaseline.find(
        (c) => c.comparatorConfigId === agg.configId,
      );
      return renderLeaderboardRow(agg, cmp);
    })
    .join("\n");

  const configIds = result.configs.map((c) => c.id);
  const taskRows = result.tasks
    .map((task) => {
      const cells = configIds
        .map((cid) => {
          const ts = result.trials.filter((t) => t.taskId === task.id && t.configId === cid);
          const passes = ts.filter((t) => t.passed).length;
          const conflicts = ts.filter((t) => t.status === "conflict" || t.status === "semantic-conflict").length;
          const cls = passes === ts.length && ts.length > 0 ? "tag-pass" : conflicts > 0 ? "tag-conflict" : passes === 0 ? "tag-fail" : "";
          return `<td class="num"><span class="tag ${cls}">${passes}/${ts.length}${conflicts > 0 ? ` (${conflicts}c)` : ""}</span></td>`;
        })
        .join("");
      return `<tr>
        <td class="mono">${escapeHtml(task.id)}</td>
        <td>${escapeHtml(task.repoId)}</td>
        <td><span class="tag">${escapeHtml(task.coupling)}</span></td>
        <td>${escapeHtml(task.title)}</td>
        ${cells}
      </tr>`;
    })
    .join("\n");

  const taskHeaders = result.configs
    .map((c) => `<th class="num">${escapeHtml(c.label)}</th>`)
    .join("");

  const crlfLine = result.manifest.crlfWarning
    ? `<p><strong>CRLF Warning:</strong> ${escapeHtml(result.manifest.crlfWarning)}</p>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>swarmbench Report — ${escapeHtml(result.suite.name)}</title>
<style>${REPORT_CSS}</style>
</head>
<body>
${banner}
<main class="container">
  <header class="report-header">
    <p class="disambig"><strong>swarmbench</strong> (<code>vitronium/swarmbench</code>) — paired 1-agent vs N-agent coding benchmark on real git worktrees. Not <code>ying1973/SwarmBench</code> (arXiv:2608.30661) or <code>x66ccff/swarmbench</code> (arXiv:2505.04364).</p>
    <h1>${escapeHtml(result.suite.name)}</h1>
    <p>${escapeHtml(result.suite.description)}</p>
    <p class="disambig">Fairness mode: <code>${escapeHtml(result.suite.fairnessMode)}</code> · Provenance: <code>${escapeHtml(result.provenance)}</code> · Tasks: <span class="mono">${result.aggregates.totalTasks}</span> across <span class="mono">${result.aggregates.repoClusterCount}</span> repos · Trials/task: <span class="mono">${result.suite.trialsPerTask}</span></p>
  </header>

  ${underpowered}

  <section class="panel">
    <h2>Leaderboard</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Configuration</th>
            <th class="num">Pass Rate [95% CI]</th>
            <th class="num">Fraction</th>
            <th class="num">Paired Δ</th>
            <th class="num">Disc. +/−</th>
            <th class="num">McNemar p</th>
            <th class="num">Speedup</th>
            <th class="num">Token Mult</th>
            <th class="num">Cost / Pass</th>
            <th class="num">Text Conflict %</th>
            <th class="num">Semantic %</th>
            <th>Pareto Tag</th>
          </tr>
        </thead>
        <tbody>${leaderboardRows}</tbody>
      </table>
    </div>
  </section>

  <section class="panel">
    <h2>Figure 1 — Cost Multiplier vs. Pass-Rate Δ</h2>
    ${renderParetoSvg(result)}
  </section>

  <div class="charts-grid">
    <section class="panel">
      <h2>Figure 2 — Paired Pass Rate by Coupling</h2>
      ${renderDumbbellSvg(result)}
    </section>
    <section class="panel">
      <h2>Figure 3 — Outcome &amp; Conflict Taxonomy</h2>
      ${renderConflictStackedSvg(result)}
    </section>
  </div>

  <section class="panel">
    <h2>Task Matrix</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Task ID</th>
            <th>Repo</th>
            <th>Coupling</th>
            <th>Title</th>
            ${taskHeaders}
          </tr>
        </thead>
        <tbody>${taskRows}</tbody>
      </table>
    </div>
  </section>

  <footer class="report-footer">
    <h3>Reproducibility Manifest</h3>
    <p><code>contentHash</code>: <span class="mono">${escapeHtml(result.manifest.contentHash)}</span> · <code>manifestHash</code>: <span class="mono">${escapeHtml(result.manifest.manifestHash)}</span></p>
    <p><code>pricingAsOf</code>: <span class="mono">${escapeHtml(result.manifest.pricingAsOf)}</span> · <code>pricingSha256</code>: <span class="mono">${escapeHtml(result.manifest.pricingSha256)}</span> · <code>seed</code>: <span class="mono">${result.manifest.seed}</span></p>
    ${crlfLine}
    <p>Generated offline by <code>@swarmbench/core</code> v0.1.0 with zero external network requests. Unknown or incomplete pricing is reported as <code>N/A</code>. Source: <a href="https://github.com/vitronium/swarmbench">vitronium/swarmbench</a> · Citation: <a href="https://github.com/vitronium/swarmbench/blob/main/CITATION.cff">CITATION.cff</a>.</p>
  </footer>
</main>
</body>
</html>`;
}
