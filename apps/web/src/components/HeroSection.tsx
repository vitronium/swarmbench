import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { CouplingTag, PairedComparisonStats, SuiteAggregateStats } from "@swarmbench/core";
import {
  computeNiceTicks,
  formatAxisMultiplier,
  formatDeltaPp,
  formatMultiplier,
} from "../utils/format";
import { COUPLING_META, COUPLING_ORDER } from "../utils/labels";

interface HeroSectionProps {
  aggregates: SuiteAggregateStats | null;
  baselineConfigId: string;
  selectedComparatorId: string | null;
  isSynthetic: boolean;
  onSelectCoupling: (tag: CouplingTag) => void;
}

const CLI_CMD =
  "node packages/cli/dist/index.js demo-data --out result.json\n" +
  "node packages/cli/dist/index.js report result.json --out reports";

export function HeroSection({
  aggregates,
  baselineConfigId,
  selectedComparatorId,
  isSynthetic,
  onSelectCoupling,
}: HeroSectionProps) {
  const [copied, setCopied] = useState(false);
  const [hoveredTag, setHoveredTag] = useState<CouplingTag | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(CLI_CMD);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  // Pick comparator for Figure 0 preview (default selectedComparatorId, else first multi-agent)
  const comparatorId =
    selectedComparatorId ??
    aggregates?.comparisonsVsBaseline[0]?.comparatorConfigId ??
    null;

  const previewPoints: {
    tag: CouplingTag;
    comp: PairedComparisonStats;
    xVal: number;
    usesTokenFallback: boolean;
  }[] = [];

  if (aggregates && comparatorId) {
    for (const tag of COUPLING_ORDER) {
      const slice = aggregates.byCoupling[tag];
      const comp = slice.comparisonsVsBaseline.find((c) => c.comparatorConfigId === comparatorId);
      if (!comp || comp.pairedTaskCount === 0) continue;
      const xVal = comp.costMultiplier ?? comp.tokenMultiplier;
      if (xVal === null) continue;
      previewPoints.push({
        tag,
        comp,
        xVal,
        usesTokenFallback: comp.costMultiplier === null,
      });
    }
  }

  const usesTokens = previewPoints.some((p) => p.usesTokenFallback);
  const xMin = Math.min(0.8, ...previewPoints.map((p) => Math.max(0.1, p.xVal * 0.9)));
  const xMax = Math.max(3.6, ...previewPoints.map((p) => p.xVal * 1.1));
  const xTicks = computeNiceTicks(xMin, xMax, 5);
  const yMin = -0.65;
  const yMax = 0.4;

  const W = 420;
  const H = 216;
  const pad = { top: 20, right: 20, bottom: 34, left: 46 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const xScale = (v: number) => pad.left + ((v - xMin) / (xMax - xMin)) * plotW;
  const yScale = (v: number) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

  const hoveredPoint = hoveredTag ? previewPoints.find((p) => p.tag === hoveredTag) ?? null : null;

  const baselineStats = aggregates?.byConfig.find((c) => c.configId === baselineConfigId) ?? null;

  return (
    <section className="hero" aria-label="Benchmark overview">
      <div>
        <p className="hero-eyebrow">Paired Multi-Agent Coding Benchmark</p>
        <h1 className="hero-title">Are multiple AI coding agents actually better than one?</h1>
        <p className="hero-thesis">
          Compares 1-agent vs N-agent runs on identical base commits with isolated git worktrees,
          non-destructive <span className="mono">git merge-tree</span> conflict taxonomy, semantic
          break checks, and Cost/Time Pareto intervals.
        </p>
        <p className="hero-disambiguation">
          Not{" "}
          <a href="https://github.com/ying1973/SwarmBench" target="_blank" rel="noopener noreferrer">
            ying1973/SwarmBench
          </a>{" "}
          (LLM orchestrator) or{" "}
          <a href="https://github.com/x66ccff/swarmbench" target="_blank" rel="noopener noreferrer">
            x66ccff/swarmbench
          </a>{" "}
          (2D grid dynamics).
        </p>

        <div className="cli-box">
          <pre className="cli-code" aria-label="CLI quickstart command">
            <code>
              <span className="cli-prompt" aria-hidden="true">
                $
              </span>
              {CLI_CMD}
            </code>
          </pre>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleCopy}
            aria-label={copied ? "Command copied" : "Copy quickstart command"}
          >
            {copied ? (
              <>
                <Check size={13} aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy size={13} aria-hidden="true" />
                Copy
              </>
            )}
          </button>
        </div>

        {aggregates && (
          <div className="hero-kpis" aria-label="Dataset summary metrics">
            <div className="kpi-item">
              <span className="kpi-label">Paired Tasks</span>
              <span className="kpi-value">{aggregates.totalTasks}</span>
            </div>
            <div className="kpi-item">
              <span className="kpi-label">Repo Clusters</span>
              <span className="kpi-value">{aggregates.repoClusterCount}</span>
            </div>
            <div className="kpi-item">
              <span className="kpi-label">Configs</span>
              <span className="kpi-value">{aggregates.byConfig.length}</span>
            </div>
            <div className="kpi-item">
              <span className="kpi-label">Baseline Pass</span>
              <span className="kpi-value">
                {baselineStats?.passRate ? `${(baselineStats.passRate.estimate * 100).toFixed(1)}%` : "N/A"}
              </span>
            </div>
          </div>
        )}
      </div>

      <figure className="figure-card" style={{ margin: 0 }}>
        <div className="figure-header">
          <div>
            <h2 className="figure-title">Figure 0 — Coupling Slice Preview</h2>
            <p className="figure-subtitle">
              {comparatorId ? `${comparatorId} vs ${baselineConfigId}` : "No comparator loaded"}
            </p>
          </div>
          {isSynthetic && <span className="tag tag-timeout">synthetic</span>}
        </div>
        <div className="figure-body" style={{ padding: "12px 12px 8px" }}>
          {previewPoints.length > 0 ? (
            <>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="svg-chart"
                role="img"
                aria-labelledby="fig0-title fig0-desc"
              >
                <title id="fig0-title">Figure 0 Pareto preview scatter</title>
                <desc id="fig0-desc">
                  Cost multiplier versus pass-rate delta across coupling slices. Click any point to filter the leaderboard.
                </desc>

                {/* Horizontal grid */}
                {[-0.6, -0.4, -0.2, 0, 0.2, 0.4].map((tick) => (
                  <g key={tick}>
                    <line
                      x1={pad.left}
                      x2={W - pad.right}
                      y1={yScale(tick)}
                      y2={yScale(tick)}
                      stroke={tick === 0 ? "var(--border-strong)" : "var(--border-subtle)"}
                      strokeWidth={1}
                      strokeDasharray={tick === 0 ? "4 3" : undefined}
                    />
                    <text
                      x={pad.left - 6}
                      y={yScale(tick) + 3.5}
                      textAnchor="end"
                      fill="var(--ink-muted)"
                      fontSize="10.5"
                      fontFamily="var(--font-mono)"
                    >
                      {tick > 0 ? `+${Math.round(tick * 100)}` : tick < 0 ? `\u2212${Math.abs(Math.round(tick * 100))}` : "0"}
                    </text>
                  </g>
                ))}

                {/* Vertical x = 1.0x reference */}
                <line
                  x1={xScale(1)}
                  x2={xScale(1)}
                  y1={pad.top}
                  y2={H - pad.bottom}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />

                {/* X ticks */}
                {xTicks.map((tick) => (
                  <text
                    key={tick}
                    x={xScale(tick)}
                    y={H - pad.bottom + 14}
                    textAnchor="middle"
                    fill="var(--ink-muted)"
                    fontSize="10.5"
                    fontFamily="var(--font-mono)"
                  >
                    {formatAxisMultiplier(tick)}
                  </text>
                ))}

                {/* Axes */}
                <line
                  x1={pad.left}
                  x2={W - pad.right}
                  y1={H - pad.bottom}
                  y2={H - pad.bottom}
                  stroke="var(--border-default)"
                />
                <line
                  x1={pad.left}
                  x2={pad.left}
                  y1={pad.top}
                  y2={H - pad.bottom}
                  stroke="var(--border-default)"
                />

                {/* Quadrant micro labels */}
                <text
                  x={W - pad.right - 2}
                  y={pad.top + 11}
                  textAnchor="end"
                  fill="var(--ink-faint)"
                  fontSize="10.5"
                >
                  Better, higher cost
                </text>
                <text
                  x={W - pad.right - 2}
                  y={H - pad.bottom - 5}
                  textAnchor="end"
                  fill="var(--ink-faint)"
                  fontSize="10.5"
                >
                  Worse, higher cost
                </text>

                {/* X axis title */}
                <text
                  x={pad.left + plotW / 2}
                  y={H - 4}
                  textAnchor="middle"
                  fill="var(--ink-muted)"
                  fontSize="10.5"
                >
                  {usesTokens ? "Token Multiplier" : "Cost Multiplier"} vs Baseline
                </text>

                {/* Points */}
                {previewPoints.map((pt) => {
                  const cx = xScale(Math.max(xMin, Math.min(xMax, pt.xVal)));
                  const cy = yScale(Math.max(yMin, Math.min(yMax, pt.comp.passRateDelta)));
                  const meta = COUPLING_META[pt.tag];
                  const active = hoveredTag === pt.tag;
                  return (
                    <g
                      key={pt.tag}
                      className="chart-point"
                      role="button"
                      tabIndex={0}
                      aria-label={`Filter by ${meta.label}: ${formatDeltaPp(pt.comp.passRateDelta)}, ${formatMultiplier(pt.xVal)}`}
                      onClick={() => onSelectCoupling(pt.tag)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectCoupling(pt.tag);
                        }
                      }}
                      onMouseEnter={() => setHoveredTag(pt.tag)}
                      onMouseLeave={() => setHoveredTag(null)}
                      onFocus={() => setHoveredTag(pt.tag)}
                      onBlur={() => setHoveredTag(null)}
                    >
                      <circle
                        cx={cx}
                        cy={cy}
                        r={active ? 8 : 6}
                        fill={meta.colorVar}
                        stroke="var(--bg-paper)"
                        strokeWidth={1.75}
                      />
                      {active && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={11}
                          fill="none"
                          stroke="var(--border-strong)"
                          strokeWidth={1.5}
                        />
                      )}
                    </g>
                  );
                })}
              </svg>

              {hoveredPoint && (
                <div
                  className="chart-tooltip"
                  style={{ top: 14, right: 14 }}
                  role="status"
                  aria-live="polite"
                >
                  <div className="chart-tooltip-title">{COUPLING_META[hoveredPoint.tag].label}</div>
                  <div className="chart-tooltip-row">
                    <span>Pass Δ</span>
                    <span>{formatDeltaPp(hoveredPoint.comp.passRateDelta)}</span>
                  </div>
                  <div className="chart-tooltip-row">
                    <span>{hoveredPoint.usesTokenFallback ? "Token mult" : "Cost mult"}</span>
                    <span>{formatMultiplier(hoveredPoint.xVal)}</span>
                  </div>
                  <div className="chart-tooltip-row">
                    <span>Action</span>
                    <span>Click to filter</span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div style={{ padding: "24px 8px", textAlign: "center", color: "var(--ink-muted)", fontSize: 12.5 }}>
              Load empirical results or enable synthetic demo to preview coupling slices.
            </div>
          )}
        </div>
        <figcaption className="figure-caption">
          <span>
            {isSynthetic ? "Synthetic preview — click a dot to filter." : "Click a dot to filter leaderboard."}
          </span>
          <span className="mono">y: pass Δ pp</span>
        </figcaption>
      </figure>
    </section>
  );
}
