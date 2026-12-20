import type { BenchmarkResult } from "../schema/index.js";

/**
 * Exports OpenTelemetry gen_ai.* JSONL summary records (one line per trial + sub-agent span).
 */
export function renderOtelJsonl(result: BenchmarkResult): string {
  const cfgById = new Map(result.configs.map((c) => [c.id, c]));
  const lines: string[] = [];

  for (const trial of result.trials) {
    const cfg = cfgById.get(trial.configId);
    const provider = cfg?.provider ?? "unknown";
    const model = cfg?.model ?? "unknown";

    lines.push(
      JSON.stringify({
        name: "swarmbench.trial",
        kind: "INTERNAL",
        attributes: {
          "gen_ai.operation.name": "invoke_agent",
          "gen_ai.provider.name": provider,
          "gen_ai.request.model": model,
          "gen_ai.agent.name": trial.configId,
          "gen_ai.usage.input_tokens": trial.totalUsage.uncachedInputTokens,
          "gen_ai.usage.output_tokens": trial.totalUsage.outputTokens,
          "gen_ai.usage.cache_read.input_tokens": trial.totalUsage.cacheReadInputTokens,
          "gen_ai.usage.cache_creation.input_tokens": trial.totalUsage.cacheCreationInputTokens,
          "gen_ai.usage.reasoning.output_tokens": trial.totalUsage.reasoningOutputTokens,
          "swarmbench.trial_id": trial.trialId,
          "swarmbench.task_id": trial.taskId,
          "swarmbench.repo_id": trial.repoId,
          "swarmbench.coupling": trial.coupling,
          "swarmbench.status": trial.status,
          "swarmbench.passed": trial.passed,
          "swarmbench.provenance": trial.provenance,
          "swarmbench.fairness_mode": result.suite.fairnessMode,
          "swarmbench.content_hash": result.manifest.contentHash,
          "swarmbench.manifest_hash": result.manifest.manifestHash,
          "swarmbench.wall_clock_ms": trial.wallClockMs,
          "swarmbench.cost_usd": trial.totalUsage.costUsd,
          "swarmbench.cost_provenance": trial.totalUsage.costProvenance,
          "swarmbench.reasoning_included_in_output": trial.totalUsage.reasoningIncludedInOutput,
          "swarmbench.has_conflict": trial.conflict?.hasConflicts ?? false,
          "swarmbench.manifest_lockfile_only": trial.conflict?.manifestLockfileOnly ?? false,
          "swarmbench.semantic_conflict": trial.conflict?.semanticConflict ?? false,
        },
      }),
    );

    for (const sub of trial.subAgents) {
      lines.push(
        JSON.stringify({
          name: "gen_ai.invoke_agent",
          kind: "CLIENT",
          attributes: {
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.provider.name": provider,
            "gen_ai.request.model": model,
            "gen_ai.agent.name": `${trial.configId}:${sub.role}:${sub.workerIndex}`,
            "gen_ai.usage.input_tokens": sub.usage.uncachedInputTokens,
            "gen_ai.usage.output_tokens": sub.usage.outputTokens,
            "gen_ai.usage.cache_read.input_tokens": sub.usage.cacheReadInputTokens,
            "gen_ai.usage.cache_creation.input_tokens": sub.usage.cacheCreationInputTokens,
            "gen_ai.usage.reasoning.output_tokens": sub.usage.reasoningOutputTokens,
            "swarmbench.trial_id": trial.trialId,
            "swarmbench.branch_name": sub.branchName,
            "swarmbench.wall_clock_ms": sub.wallClockMs,
            "swarmbench.exit_code": sub.exitCode,
          },
        }),
      );
    }
  }

  return lines.join("\n") + (lines.length > 0 ? "\n" : "");
}
