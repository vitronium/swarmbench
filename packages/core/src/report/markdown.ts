import {
  CouplingTagValues,
  hasSyntheticData,
  SYNTHETIC_LABEL,
  type BenchmarkResult,
} from "../schema/index.js";
import { escapeMarkdownCell } from "./escape.js";

const DEFAULT_MAX_BYTES = 950 * 1024; // Safe headroom under GitHub's 1 MiB step summary limit

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtP(p: number): string {
  return p < 0.001 ? "< 0.001" : p.toFixed(3);
}

function fmtDeltaPp(d: number): string {
  const rawPp = d * 100;
  const pp = Math.abs(rawPp) < 0.05 ? 0 : rawPp;
  const sign = pp > 0 ? "+" : pp < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(pp).toFixed(1)} pp`;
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

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export interface RenderMarkdownOptions {
  maxBytes?: number | undefined;
}

export function renderMarkdownReport(
  result: BenchmarkResult,
  opts: RenderMarkdownOptions = {},
): string {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const lines: string[] = [];

  if (hasSyntheticData(result)) {
    lines.push(
      `> **WARNING:** ${result.syntheticNotice?.syntheticLabel ?? SYNTHETIC_LABEL} (seed \`${result.manifest.seed}\`).`,
    );
    lines.push("");
  }

  lines.push(`# ${escapeMarkdownCell(result.suite.name)}`);
  lines.push("");
  lines.push(
    "> **Disambiguation:** `swarmbench` (`vitronium/swarmbench`) is a TypeScript paired coding-agent benchmark on git worktrees — not `ying1973/SwarmBench` (`arXiv:2608.30661`) or `x66ccff/swarmbench` (`arXiv:2505.04364`).",
  );
  lines.push("");
  lines.push(
    `- **Fairness mode:** \`${result.suite.fairnessMode}\` | **Provenance:** \`${result.provenance}\` | **Tasks:** ${result.aggregates.totalTasks} (${result.aggregates.repoClusterCount} repos) | **Trials/task:** ${result.suite.trialsPerTask}`,
  );
  if (result.aggregates.underpowered) {
    lines.push(
      `- **Underpowered:** Yes (\`${result.aggregates.underpoweredReasons.join(", ")}\`). Do not treat point estimates as conclusive.`,
    );
  }
  lines.push("");
  lines.push("## Leaderboard");
  lines.push("");
  lines.push(
    "| Config | Pass Rate [95% CI] | Fraction | Paired Δ | Disc. +/- | McNemar p | Speedup | Token Mult | Cost / Pass | Text Conflict | Semantic | Pareto |",
  );
  lines.push(
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |",
  );
  for (const agg of result.aggregates.byConfig) {
    const cmp = result.aggregates.comparisonsVsBaseline.find(
      (c) => c.comparatorConfigId === agg.configId,
    );
    const rate = agg.passRate
      ? `${fmtPct(agg.passRate.estimate)} [${(agg.passRate.lower * 100).toFixed(1)}, ${(agg.passRate.upper * 100).toFixed(1)}]`
      : "N/A";
    const cost = fmtUsd(agg.costPerResolvedTaskUsd);
    lines.push(
      `| ${escapeMarkdownCell(agg.label)} | ${rate} | ${agg.resolvedTrials}/${agg.totalTrials} | ${cmp ? fmtDeltaPp(cmp.passRateDelta) : "—"} | ${cmp ? `+${cmp.mcnemar.multiOnlyPass} / -${cmp.mcnemar.singleOnlyPass}` : "—"} | ${cmp ? fmtP(cmp.mcnemar.exactP) : "—"} | ${cmp?.wallClockSpeedup != null ? `${cmp.wallClockSpeedup.toFixed(2)}×` : cmp ? "N/A" : "1.00×"} | ${cmp?.tokenMultiplier != null ? `${cmp.tokenMultiplier.toFixed(2)}×` : cmp ? "N/A" : "1.00×"} | ${cost} | ${fmtPct(agg.textConflictRate)} | ${fmtPct(agg.semanticConflictRate)} | ${cmp ? `\`${cmp.paretoTag}\`` : "`baseline`"} |`,
    );
  }
  lines.push("");
  lines.push("## Coupling Slices");
  lines.push("");
  lines.push("| Coupling | Tasks | " + result.configs.map((c) => escapeMarkdownCell(c.label)).join(" | ") + " |");
  lines.push("| :--- | ---: | " + result.configs.map(() => "---:").join(" | ") + " |");
  for (const tag of CouplingTagValues) {
    const slice = result.aggregates.byCoupling[tag];
    if (slice.taskCount === 0) {
      continue;
    }
    const cols = slice.byConfig.map((agg) =>
      agg.passRate ? `${agg.resolvedTrials}/${agg.totalTrials} (${fmtPct(agg.passRate.estimate)})` : "0/0",
    );
    lines.push(`| \`${tag}\` | ${slice.taskCount} | ${cols.join(" | ")} |`);
  }

  const footer = [
    "",
    "## Reproducibility Manifest",
    "",
    `- \`contentHash\`: \`${result.manifest.contentHash}\``,
    `- \`manifestHash\`: \`${result.manifest.manifestHash}\``,
    `- \`pricingAsOf\`: \`${result.manifest.pricingAsOf}\` (\`${result.manifest.pricingSha256}\`)`,
    `- \`seed\`: \`${result.manifest.seed}\` | \`bootstrapIterations\`: \`${result.manifest.bootstrapIterations}\``,
    ...(result.manifest.crlfWarning !== undefined
      ? [`- **CRLF Warning:** ${escapeMarkdownCell(result.manifest.crlfWarning)}`]
      : []),
    "",
  ].join("\n");

  const body = lines.join("\n") + "\n";

  if (result.tasks.length === 0) {
    const emptyCandidate = body + footer;
    if (utf8ByteLength(emptyCandidate) <= maxBytes) {
      return emptyCandidate;
    }
    const encoder = new TextEncoder();
    const decoder = new TextDecoder("utf-8");
    return decoder.decode(encoder.encode(emptyCandidate).slice(0, Math.max(0, maxBytes)));
  }

  const appendixHeader = `\n## Task Appendix\n\n| Task ID | Repo | Coupling | ${result.configs.map((c) => escapeMarkdownCell(c.label)).join(" | ")} |\n| :--- | :--- | :--- | ${result.configs.map(() => "---:").join(" | ")} |\n`;
  const truncationNotice = "\n> *Task appendix truncated to stay within Markdown byte limit.*\n";

  let appendix = appendixHeader;
  const fixedBytes =
    utf8ByteLength(body) +
    utf8ByteLength(appendixHeader) +
    utf8ByteLength(truncationNotice) +
    utf8ByteLength(footer);
  let currentBytes = fixedBytes;
  let truncated = false;
  for (const task of result.tasks) {
    const cells = result.configs.map((cfg) => {
      const ts = result.trials.filter((t) => t.taskId === task.id && t.configId === cfg.id);
      const passes = ts.filter((t) => t.passed).length;
      return `${passes}/${ts.length}`;
    });
    const row = `| \`${escapeMarkdownCell(task.id)}\` | ${escapeMarkdownCell(task.repoId)} | \`${task.coupling}\` | ${cells.join(" | ")} |\n`;
    const rowBytes = utf8ByteLength(row);
    if (currentBytes + rowBytes > maxBytes) {
      truncated = true;
      break;
    }
    appendix += row;
    currentBytes += rowBytes;
  }

  const candidate = body + appendix + (truncated ? truncationNotice : "") + footer;
  if (utf8ByteLength(candidate) <= maxBytes) {
    return candidate;
  }
  // If even header+footer exceeded a very small custom maxBytes, hard-slice safely at UTF-8 boundary.
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8");
  const bytes = encoder.encode(body + footer);
  return decoder.decode(bytes.slice(0, Math.max(0, maxBytes)));
}
