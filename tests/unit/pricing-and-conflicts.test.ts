import { describe, expect, it } from "vitest";
import {
  aggregateSuite,
  calculateCost,
  classifyConflictCategory,
  computeTotalTokens,
  isManifestOrLockfile,
  parseMergeTreeOutput,
  sumTokenUsage,
  type PricingTable,
  type TokenUsage,
} from "@swarmbench/core";
import { parseUsageOutput } from "@swarmbench/core/node";

const SAMPLE_PRICING: PricingTable = {
  schemaVersion: "1.0.0",
  asOf: "2026-12-01",
  source: "unit-test-fixture",
  sha256: "0".repeat(64),
  currency: "USD",
  models: {
    "claude-test": {
      provider: "anthropic",
      inputPer1MTokensUsd: 3,
      cacheReadPer1MTokensUsd: 0.3,
      cacheCreationPer1MTokensUsd: 3.75,
      outputPer1MTokensUsd: 15,
      reasoningPer1MTokensUsd: 15,
    },
    "gpt-test": {
      provider: "openai",
      inputPer1MTokensUsd: 2,
      cacheReadPer1MTokensUsd: 0.5,
      cacheCreationPer1MTokensUsd: null,
      outputPer1MTokensUsd: 8,
      reasoningPer1MTokensUsd: 8,
    },
  },
};

describe("token normalization and cost calculation", () => {
  it("preserves Anthropic uncached input separately from cache read/creation tokens", () => {
    const usage = parseUsageOutput(
      "claude",
      JSON.stringify({
        input_tokens: 100,
        cache_read_input_tokens: 500,
        cache_creation_input_tokens: 200,
        output_tokens: 50,
      }),
    );
    expect(usage.uncachedInputTokens).toBe(100);
    expect(usage.cacheReadInputTokens).toBe(500);
    expect(usage.cacheCreationInputTokens).toBe(200);
    expect(usage.outputTokens).toBe(50);

    // 100*3 + 500*0.3 + 200*3.75 + 50*15 = 300 + 150 + 750 + 750 = 1950 per 1M => 0.00195 USD
    const priced = calculateCost(usage, "claude-test", SAMPLE_PRICING);
    expect(priced.costProvenance).toBe("estimated");
    expect(priced.costUsd).toBeCloseTo(0.00195, 10);
  });

  it("subtracts cached tokens for OpenAI/Codex and avoids double-counting reasoning output", () => {
    const usage = parseUsageOutput(
      "codex",
      JSON.stringify({
        input_tokens: 600,
        cached_input_tokens: 500,
        output_tokens: 300,
        reasoning_output_tokens: 120,
      }),
    );
    expect(usage.uncachedInputTokens).toBe(100);
    expect(usage.cacheReadInputTokens).toBe(500);
    expect(usage.outputTokens).toBe(300);
    expect(usage.reasoningOutputTokens).toBe(120);
    expect(usage.reasoningIncludedInOutput).toBe(true);

    // reasoningIncludedInOutput === true => total tokens = 100 + 500 + 0 + 300 = 900 (NOT 1020)
    expect(computeTotalTokens(usage)).toBe(900);

    // 100*2 + 500*0.5 + 300*8 = 200 + 250 + 2400 = 2850 per 1M => 0.00285 USD (reasoning NOT double billed)
    const priced = calculateCost(usage, "gpt-test", SAMPLE_PRICING);
    expect(priced.costUsd).toBeCloseTo(0.00285, 10);
  });

  it("adds separate reasoning tokens when reasoningIncludedInOutput is false", () => {
    const usage: TokenUsage = {
      uncachedInputTokens: 100,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      outputTokens: 200,
      reasoningOutputTokens: 150,
      reasoningIncludedInOutput: false,
      costUsd: null,
      costProvenance: "unknown",
    };
    expect(computeTotalTokens(usage)).toBe(450);

    // 100*3 + 200*15 + 150*15 = 300 + 3000 + 2250 = 5550 per 1M => 0.00555 USD
    const priced = calculateCost(usage, "claude-test", SAMPLE_PRICING);
    expect(priced.costUsd).toBeCloseTo(0.00555, 10);
  });

  it("returns null costUsd and unknown provenance for unlisted models (never $0)", () => {
    const usage = parseUsageOutput(
      "claude",
      JSON.stringify({
        input_tokens: 1000,
        output_tokens: 500,
      }),
    );
    const priced = calculateCost(usage, "unlisted-model-xyz", SAMPLE_PRICING);
    expect(priced.costUsd).toBeNull();
    expect(priced.costProvenance).toBe("unknown");
  });

  it("sums TokenUsage records accurately across sub-agents", () => {
    const a: TokenUsage = {
      uncachedInputTokens: 100,
      cacheReadInputTokens: 200,
      cacheCreationInputTokens: 50,
      outputTokens: 80,
      reasoningOutputTokens: 20,
      reasoningIncludedInOutput: true,
      costUsd: 0.1,
      costProvenance: "estimated",
    };
    const b: TokenUsage = {
      uncachedInputTokens: 150,
      cacheReadInputTokens: 100,
      cacheCreationInputTokens: 0,
      outputTokens: 120,
      reasoningOutputTokens: 30,
      reasoningIncludedInOutput: true,
      costUsd: null,
      costProvenance: "unknown",
    };
    const summed = sumTokenUsage([a, b]);
    expect(summed.uncachedInputTokens).toBe(250);
    expect(summed.cacheReadInputTokens).toBe(300);
    expect(summed.cacheCreationInputTokens).toBe(50);
    expect(summed.outputTokens).toBe(200);
    expect(summed.reasoningOutputTokens).toBe(50);
    // Any unknown cost propagates as unknown/null
    expect(summed.costUsd).toBeNull();
    expect(summed.costProvenance).toBe("unknown");
  });

  it("sets costPerResolvedTaskUsd to null when resolvedTrials === 0 or !costComplete", () => {
    const configs = [
      {
        id: "single",
        label: "Single",
        strategy: "single" as const,
        agentCount: 1,
        adapter: "fixture" as const,
        model: "claude-test",
        provider: "anthropic",
      },
      {
        id: "multi",
        label: "Multi",
        strategy: "parallel-worktrees" as const,
        agentCount: 2,
        adapter: "fixture" as const,
        model: "unknown-model",
        provider: "unknown",
      },
    ];
    const tasks = [
      {
        id: "t-1",
        title: "Task 1",
        repoId: "repo-a",
        coupling: "disjoint" as const,
        difficulty: "easy" as const,
        language: "typescript",
      },
    ];
    const agg = aggregateSuite({
      configs,
      tasks,
      baselineConfigId: "single",
      seed: 1,
      bootstrapIterations: 200,
      trials: [
        {
          trialId: "t-1__single__t0",
          taskId: "t-1",
          repoId: "repo-a",
          coupling: "disjoint",
          configId: "single",
          trialIndex: 0,
          status: "fail",
          passed: false,
          verifierExitCode: 1,
          verifierPassed: false,
          wallClockMs: 1000,
          totalUsage: {
            uncachedInputTokens: 100,
            cacheReadInputTokens: 0,
            cacheCreationInputTokens: 0,
            outputTokens: 50,
            reasoningOutputTokens: 0,
            reasoningIncludedInOutput: true,
            costUsd: 0.25,
            costProvenance: "estimated",
          },
          subAgents: [],
          conflict: null,
          provenance: "local-run",
        },
        {
          trialId: "t-1__multi__t0",
          taskId: "t-1",
          repoId: "repo-a",
          coupling: "disjoint",
          configId: "multi",
          trialIndex: 0,
          status: "pass",
          passed: true,
          verifierExitCode: 0,
          verifierPassed: true,
          wallClockMs: 800,
          totalUsage: {
            uncachedInputTokens: 200,
            cacheReadInputTokens: 0,
            cacheCreationInputTokens: 0,
            outputTokens: 100,
            reasoningOutputTokens: 0,
            reasoningIncludedInOutput: true,
            costUsd: null,
            costProvenance: "unknown",
          },
          subAgents: [],
          conflict: null,
          provenance: "local-run",
        },
      ],
    });

    const singleStats = agg.byConfig.find((c) => c.configId === "single");
    const multiStats = agg.byConfig.find((c) => c.configId === "multi");
    expect(singleStats?.resolvedTrials).toBe(0);
    expect(singleStats?.costPerResolvedTaskUsd).toBeNull();
    expect(multiStats?.costComplete).toBe(false);
    expect(multiStats?.costPerResolvedTaskUsd).toBeNull();
  });
});

describe("parseUsageOutput", () => {
  it("flags Claude Code total_cost_usd as estimated with explanatory note", () => {
    const stdout = JSON.stringify({
      usage: {
        input_tokens: 120,
        cache_read_input_tokens: 400,
        cache_creation_input_tokens: 80,
        output_tokens: 60,
      },
      total_cost_usd: 0.042,
    });
    const parsed = parseUsageOutput("claude", stdout, "");
    expect(parsed.uncachedInputTokens).toBe(120);
    expect(parsed.cacheReadInputTokens).toBe(400);
    expect(parsed.cacheCreationInputTokens).toBe(80);
    expect(parsed.outputTokens).toBe(60);
    expect(parsed.costUsd).toBeCloseTo(0.042, 6);
    expect(parsed.costProvenance).toBe("estimated");
    expect(parsed.costNote?.toLowerCase()).toContain("estimated");
  });

  it("parses Codex JSONL usage events", () => {
    const stdout = [
      JSON.stringify({ type: "thread.started" }),
      JSON.stringify({
        type: "turn.completed",
        usage: {
          input_tokens: 1000,
          cached_input_tokens: 750,
          output_tokens: 200,
          reasoning_output_tokens: 50,
        },
      }),
    ].join("\n");
    const parsed = parseUsageOutput("codex", stdout, "");
    expect(parsed.uncachedInputTokens).toBe(250);
    expect(parsed.cacheReadInputTokens).toBe(750);
    expect(parsed.outputTokens).toBe(200);
    expect(parsed.reasoningIncludedInOutput).toBe(true);
  });

  it("parses Gemini usageMetadata payloads", () => {
    const stdout = JSON.stringify({
      usageMetadata: {
        promptTokenCount: 500,
        cachedContentTokenCount: 200,
        candidatesTokenCount: 150,
        thoughtsTokenCount: 50,
        totalTokenCount: 700,
      },
    });
    const parsed = parseUsageOutput("gemini", stdout, "");
    expect(parsed.uncachedInputTokens).toBeGreaterThanOrEqual(0);
    expect(parsed.cacheReadInputTokens).toBe(200);
    expect(parsed.outputTokens).toBeGreaterThanOrEqual(150);
    expect(parsed.reasoningOutputTokens).toBe(50);
    expect(parsed.reasoningIncludedInOutput).toBe(false);
  });

  it("parses Aider structured JSON summaries as estimated cost", () => {
    const stdout = JSON.stringify({
      prompt_tokens: 800,
      completion_tokens: 240,
      cost: 0.015,
    });
    const parsed = parseUsageOutput("aider", stdout, "");
    expect(parsed.uncachedInputTokens).toBe(800);
    expect(parsed.outputTokens).toBe(240);
    expect(parsed.costUsd).toBeCloseTo(0.015, 6);
    expect(parsed.costProvenance).toBe("estimated");
  });

  it("parses generic canonical TokenUsage JSON", () => {
    const canonical: TokenUsage = {
      uncachedInputTokens: 321,
      cacheReadInputTokens: 100,
      cacheCreationInputTokens: 50,
      outputTokens: 99,
      reasoningOutputTokens: 0,
      reasoningIncludedInOutput: true,
      costUsd: 0.123,
      costProvenance: "reported",
    };
    const parsed = parseUsageOutput("generic", JSON.stringify(canonical), "");
    expect(parsed).toEqual(canonical);
  });

  it("parses Codex nested info.last_token_usage events", () => {
    const stdout = JSON.stringify({
      type: "event_msg",
      info: {
        last_token_usage: {
          input_tokens: 600,
          cached_input_tokens: 400,
          output_tokens: 120,
          reasoning_output_tokens: 30,
        },
      },
    });
    const parsed = parseUsageOutput("codex", stdout, "");
    expect(parsed.uncachedInputTokens).toBe(200);
    expect(parsed.cacheReadInputTokens).toBe(400);
    expect(parsed.outputTokens).toBe(120);
    expect(parsed.reasoningOutputTokens).toBe(30);
    expect(parsed.reasoningIncludedInOutput).toBe(true);
    expect(parsed.costUsd).toBeNull();
    expect(parsed.costProvenance).toBe("unknown");
  });

  it("infers Gemini reasoningIncludedInOutput=true when totalTokenCount matches prompt + candidates", () => {
    const stdout = JSON.stringify({
      usageMetadata: {
        promptTokenCount: 500,
        cachedContentTokenCount: 100,
        candidatesTokenCount: 200,
        thoughtsTokenCount: 60,
        totalTokenCount: 700,
      },
    });
    const parsed = parseUsageOutput("gemini", stdout, "");
    expect(parsed.uncachedInputTokens).toBe(400);
    expect(parsed.cacheReadInputTokens).toBe(100);
    expect(parsed.outputTokens).toBe(200);
    expect(parsed.reasoningOutputTokens).toBe(60);
    expect(parsed.reasoningIncludedInOutput).toBe(true);
    expect(parsed.costUsd).toBeNull();
    expect(parsed.costProvenance).toBe("unknown");
  });

  it("parses Aider cache_read_tokens, cache_write_tokens, and total_cost", () => {
    const stdout = JSON.stringify({
      prompt_tokens: 1000,
      completion_tokens: 300,
      cache_read_tokens: 450,
      cache_write_tokens: 150,
      total_cost: 0.0275,
    });
    const parsed = parseUsageOutput("aider", stdout, "");
    expect(parsed.uncachedInputTokens).toBe(1000);
    expect(parsed.cacheReadInputTokens).toBe(450);
    expect(parsed.cacheCreationInputTokens).toBe(150);
    expect(parsed.outputTokens).toBe(300);
    expect(parsed.reasoningIncludedInOutput).toBe(false);
    expect(parsed.costUsd).toBeCloseTo(0.0275, 6);
    expect(parsed.costProvenance).toBe("estimated");
    expect(parsed.costNote?.toLowerCase()).toContain("aider");
  });

  it("falls back backwards across multi-event JSONL when trailing objects lack usage fields", () => {
    const codexStdout = [
      JSON.stringify({
        type: "event_msg",
        info: {
          last_token_usage: {
            input_tokens: 500,
            cached_input_tokens: 100,
            output_tokens: 80,
            reasoning_output_tokens: 20,
          },
        },
      }),
      JSON.stringify({ type: "session.completed", ok: true }),
    ].join("\n");
    const codexParsed = parseUsageOutput("codex", codexStdout, "");
    expect(codexParsed.uncachedInputTokens).toBe(400);
    expect(codexParsed.cacheReadInputTokens).toBe(100);
    expect(codexParsed.outputTokens).toBe(80);
    expect(codexParsed.reasoningIncludedInOutput).toBe(true);
    expect(codexParsed.costProvenance).toBe("unknown");

    const aiderStdout = [
      JSON.stringify({
        prompt_tokens: 320,
        completion_tokens: 90,
        cache_read_tokens: 50,
        cache_write_tokens: 10,
        total_cost: 0.004,
      }),
      JSON.stringify({ status: "done" }),
    ].join("\n");
    const aiderParsed = parseUsageOutput("aider", aiderStdout, "");
    expect(aiderParsed.uncachedInputTokens).toBe(320);
    expect(aiderParsed.cacheReadInputTokens).toBe(50);
    expect(aiderParsed.cacheCreationInputTokens).toBe(10);
    expect(aiderParsed.outputTokens).toBe(90);
    expect(aiderParsed.reasoningIncludedInOutput).toBe(false);
    expect(aiderParsed.costUsd).toBeCloseTo(0.004, 6);
    expect(aiderParsed.costProvenance).toBe("estimated");
  });

  it("returns safe unknown usage for parser='none' and malformed garbage input", () => {
    const none = parseUsageOutput("none", "anything here", "");
    expect(none.costUsd).toBeNull();
    expect(none.costProvenance).toBe("unknown");

    for (const parser of ["claude", "codex", "gemini", "aider", "generic"] as const) {
      const garbage = parseUsageOutput(parser, "{not-valid-json<<<\u0000\n!!!", "stderr noise");
      expect(garbage.costUsd).toBeNull();
      expect(garbage.costProvenance).toBe("unknown");
      expect(garbage.uncachedInputTokens).toBe(0);
    }
  });
});

describe("merge-tree NUL output parsing and conflict taxonomy", () => {
  it("classifies all 7 conflict categories from git merge-tree messages", () => {
    expect(classifyConflictCategory("CONFLICT (content): Merge conflict in src/a.ts")).toBe(
      "content",
    );
    expect(
      classifyConflictCategory("CONFLICT (modify/delete): src/b.ts deleted in HEAD"),
    ).toBe("modify/delete");
    expect(classifyConflictCategory("CONFLICT (add/add): Merge conflict in src/c.ts")).toBe(
      "add/add",
    );
    expect(
      classifyConflictCategory("CONFLICT (rename/delete): old.ts renamed to new.ts"),
    ).toBe("rename/delete");
    expect(
      classifyConflictCategory("CONFLICT (rename/rename): a.ts renamed to b.ts"),
    ).toBe("rename/rename");
    expect(
      classifyConflictCategory("CONFLICT (file/directory): conflict on path"),
    ).toBe("directory/file");
    expect(
      classifyConflictCategory("CONFLICT (directory/file): conflict on path"),
    ).toBe("directory/file");
    expect(
      classifyConflictCategory("CONFLICT (submodule): Merge conflict in vendor/sub"),
    ).toBe("other");
  });

  it("parses NUL-delimited output with all 7 categories, spaces, and Unicode filenames", () => {
    const oid = "a".repeat(40);
    const files = [
      "src/my file — café.ts",
      "docs/日本語.md",
      "src/added.ts",
      "src/renamed-del.ts",
      "src/renamed-both.ts",
      "src/dir-clash",
      "vendor/sub",
    ];
    const messages = [
      `Auto-merging ${files[0]}`,
      `CONFLICT (content): Merge conflict in ${files[0]}`,
      `CONFLICT (modify/delete): ${files[1]} deleted in branchB and modified in branchA.`,
      `CONFLICT (add/add): Merge conflict in ${files[2]}`,
      `CONFLICT (rename/delete): ${files[3]} deleted in branchB`,
      `CONFLICT (rename/rename): ${files[4]} renamed differently`,
      `CONFLICT (file/directory): directory in the way of ${files[5]}`,
      `CONFLICT (submodule): Merge conflict in ${files[6]}`,
    ];
    const raw = [oid, ...files, "", ...messages].join("\0") + "\0";

    const parsed = parseMergeTreeOutput(raw, 1, "0".repeat(40), ["branchA", "branchB"]);
    expect(parsed.mergedTreeOid).toBe(oid);
    expect(parsed.files).toHaveLength(7);
    expect(parsed.files.map((f) => f.path)).toEqual(files);
    expect(parsed.files.map((f) => f.category)).toEqual([
      "content",
      "modify/delete",
      "add/add",
      "rename/delete",
      "rename/rename",
      "directory/file",
      "other",
    ]);
    expect(parsed.files.length > 0 && parsed.files.every((f) => f.isManifestOrLockfile)).toBe(false);
  });

  it("detects manifest/lockfile-only conflicts accurately", () => {
    const lockfiles = [
      "package.json",
      "package-lock.json",
      "npm-shrinkwrap.json",
      "pnpm-lock.yaml",
      "yarn.lock",
      "bun.lock",
      "bun.lockb",
      "Cargo.lock",
      "Cargo.toml",
      "uv.lock",
      "poetry.lock",
      "Pipfile.lock",
      "go.sum",
      "go.mod",
      "composer.lock",
      "Gemfile.lock",
      "flake.lock",
      "mix.lock",
      "pubspec.lock",
      "gradle.lockfile",
      "pdm.lock",
      "pyproject.toml",
      "composer.json",
    ];
    for (const file of lockfiles) {
      expect(isManifestOrLockfile(`nested/dir/${file}`)).toBe(true);
    }
    expect(isManifestOrLockfile("nested\\dir\\FLAKE.LOCK")).toBe(true);
    for (const file of ["src/index.ts", "src/flake.lock.ts", "composer.json.bak", "pyproject.toml.example"]) {
      expect(isManifestOrLockfile(file)).toBe(false);
    }

    const oid = "b".repeat(40);
    const lockOnlyRaw =
      [
        oid,
        "package.json",
        "pnpm-lock.yaml",
        "",
        "CONFLICT (content): Merge conflict in package.json",
        "CONFLICT (content): Merge conflict in pnpm-lock.yaml",
      ].join("\0") + "\0";
    const lockParsed = parseMergeTreeOutput(lockOnlyRaw, 1, "0".repeat(40), ["w0", "w1"]);
    expect(lockParsed.files.length > 0 && lockParsed.files.every((f) => f.isManifestOrLockfile)).toBe(
      true,
    );

    const mixedRaw =
      [
        oid,
        "package.json",
        "src/index.ts",
        "",
        "CONFLICT (content): Merge conflict in package.json",
        "CONFLICT (content): Merge conflict in src/index.ts",
      ].join("\0") + "\0";
    const mixedParsed = parseMergeTreeOutput(mixedRaw, 1, "0".repeat(40), ["w0", "w1"]);
    expect(mixedParsed.files.length > 0 && mixedParsed.files.every((f) => f.isManifestOrLockfile)).toBe(
      false,
    );
  });

  it("uses exact path boundary matching so src/a.ts.bak never attaches to src/a.ts", () => {
    const oid = "c".repeat(40);
    const raw =
      [
        oid,
        "src/a.ts",
        "src/a.ts.bak",
        "",
        "CONFLICT (modify/delete): src/a.ts.bak deleted in branchB and modified in branchA.",
        "CONFLICT (content): Merge conflict in src/a.ts",
      ].join("\0") + "\0";

    const parsed = parseMergeTreeOutput(raw, 1, "0".repeat(40), ["branchA", "branchB"]);
    const aFile = parsed.files.find((f) => f.path === "src/a.ts");
    const bakFile = parsed.files.find((f) => f.path === "src/a.ts.bak");
    expect(aFile?.category).toBe("content");
    expect(aFile?.message).toBe("CONFLICT (content): Merge conflict in src/a.ts");
    expect(bakFile?.category).toBe("modify/delete");
    expect(bakFile?.message).toContain("src/a.ts.bak");
  });
});
