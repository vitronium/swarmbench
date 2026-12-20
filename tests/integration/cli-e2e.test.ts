import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { BenchmarkResultSchema } from "@swarmbench/core";

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI_BIN = path.join(ROOT_DIR, "packages/cli/dist/index.js");
const FALLBACK_WIN_GIT = "C:\\Program Files\\Git\\cmd\\git.exe";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function getGitBin(): string {
  if (process.env.SWARMBENCH_GIT_BIN) return process.env.SWARMBENCH_GIT_BIN;
  if (process.platform === "win32" && fs.existsSync(FALLBACK_WIN_GIT)) return FALLBACK_WIN_GIT;
  return "git";
}

async function runCli(
  args: string[],
  options: { cwd?: string; expectFail?: boolean } = {},
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const env = { ...process.env, SWARMBENCH_GIT_BIN: getGitBin() };
  try {
    const res = await execFileAsync(process.execPath, [CLI_BIN, ...args], {
      cwd: options.cwd ?? ROOT_DIR,
      env,
      shell: false,
      windowsHide: true,
    });
    if (options.expectFail) {
      throw new Error(`Expected CLI to fail for [${args.join(" ")}], but exited 0`);
    }
    return { stdout: res.stdout, stderr: res.stderr, exitCode: 0 };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number };
    if (!options.expectFail) {
      throw new Error(
        `CLI failed (${e.code}) for [${args.join(" ")}]\nSTDOUT: ${e.stdout ?? ""}\nSTDERR: ${e.stderr ?? ""}`,
      );
    }
    return { stdout: e.stdout ?? "", stderr: e.stderr ?? "", exitCode: e.code ?? 1 };
  }
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const hooksNull = process.platform === "win32" ? "NUL" : "/dev/null";
  const res = await execFileAsync(
    getGitBin(),
    [
      "-c",
      `core.hooksPath=${hooksNull}`,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      ...args,
    ],
    { cwd, shell: false, windowsHide: true },
  );
  return res.stdout.trim();
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("swarmbench CLI end-to-end", () => {
  it("passes schema --check and demo-data --check against checked-in artifacts", async () => {
    const schemaRes = await runCli(["schema", "--out", "schemas", "--check"]);
    expect(schemaRes.exitCode).toBe(0);

    const demoRes = await runCli([
      "demo-data",
      "--out",
      "data/demo/synthetic-suite.json",
      "--check",
    ]);
    expect(demoRes.exitCode).toBe(0);
  });

  it("validates pricing tables and rejects tampered SHA-256 digests", async () => {
    const validRes = await runCli([
      "validate",
      path.join("data", "pricing", "default-pricing.json"),
      "--kind",
      "pricing",
    ]);
    expect(validRes.exitCode).toBe(0);
    expect(validRes.stdout).toContain("OK [pricing]");

    const tempDir = makeTempDir("sb-pricing-");
    const tamperedPath = path.join(tempDir, "tampered-pricing.json");
    const original = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, "data", "pricing", "default-pricing.json"), "utf8"),
    ) as { models: Record<string, { inputPer1MTokensUsd: number }> };
    const firstModel = Object.keys(original.models)[0]!;
    original.models[firstModel]!.inputPer1MTokensUsd += 1;
    fs.writeFileSync(tamperedPath, JSON.stringify(original, null, 2) + "\n", "utf8");

    const badRes = await runCli(["validate", tamperedPath, "--kind", "pricing"], {
      expectFail: true,
    });
    expect(badRes.exitCode).not.toBe(0);
    expect(badRes.stderr + badRes.stdout).toMatch(/sha256 mismatch/i);
  });

  it("validates all 5 example tasks and fixtures/demo-suite.yaml", async () => {
    const exampleDir = path.join(ROOT_DIR, "tasks/examples");
    const taskFiles = fs
      .readdirSync(exampleDir)
      .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
      .sort();
    expect(taskFiles.length).toBe(5);

    for (const file of taskFiles) {
      const res = await runCli(["validate", path.join("tasks/examples", file), "--kind", "task"]);
      expect(res.exitCode).toBe(0);
    }

    const suiteRes = await runCli(["validate", "fixtures/demo-suite.yaml", "--kind", "suite"]);
    expect(suiteRes.exitCode).toBe(0);
  });

  it("scaffolds with init, validates output, and refuses overwrite without --force", async () => {
    const dir = makeTempDir("sb-init-");
    const initRes = await runCli(["init", dir]);
    expect(initRes.exitCode).toBe(0);
    expect(fs.existsSync(path.join(dir, "suite.yaml"))).toBe(true);

    const valRes = await runCli(["validate", path.join(dir, "suite.yaml"), "--kind", "suite"]);
    expect(valRes.exitCode).toBe(0);

    const refused = await runCli(["init", dir], { expectFail: true });
    expect(refused.exitCode).not.toBe(0);

    const forced = await runCli(["init", dir, "--force"]);
    expect(forced.exitCode).toBe(0);
  });

  it("refuses compare on synthetic data without --include-synthetic and succeeds with it", async () => {
    const refused = await runCli(["compare", "data/demo/synthetic-suite.json"], {
      expectFail: true,
    });
    expect(refused.exitCode).not.toBe(0);

    const ok = await runCli([
      "compare",
      "data/demo/synthetic-suite.json",
      "--include-synthetic",
      "--format",
      "json",
    ]);
    expect(ok.exitCode).toBe(0);
    expect(() => JSON.parse(ok.stdout)).not.toThrow();
  });

  it("runs a real fixture suite reproducing clean merge, text conflict, and semantic conflict, then reports and exports all formats", async () => {
    const workDir = makeTempDir("sb-e2e-");
    const repoDir = path.join(workDir, "repo");
    const patchesDir = path.join(workDir, "patches");
    const outDir = path.join(workDir, "out");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(patchesDir, { recursive: true });

    // Initialize local fixture git repository
    await runGit(repoDir, ["init", "-b", "main"]);
    fs.writeFileSync(
      path.join(repoDir, "package.json"),
      JSON.stringify({ name: "fixture-repo", type: "module" }, null, 2) + "\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(repoDir, "a.js"),
      "export function alpha() { return 1; }\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(repoDir, "b.js"),
      "export function beta() { return 2; }\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(repoDir, "shared.js"),
      "export function greet(name) { return 'hi ' + name; }\n",
      "utf8",
    );
    await runGit(repoDir, ["add", "."]);
    await runGit(repoDir, ["commit", "-m", "base commit"]);
    const baseSha = await runGit(repoDir, ["rev-parse", "HEAD"]);

    // Helper to produce exact git diff patch strings
    const writePatch = (name: string, content: string): string => {
      fs.writeFileSync(path.join(patchesDir, name), content, "utf8");
      return `patches/${name}`;
    };

    const cleanPatchA = writePatch(
      "clean-a.patch",
      [
        "diff --git a/a.js b/a.js",
        "--- a/a.js",
        "+++ b/a.js",
        "@@ -1 +1 @@",
        "-export function alpha() { return 1; }",
        "+export function alpha() { return 10; }",
        "",
      ].join("\n"),
    );
    const cleanPatchB = writePatch(
      "clean-b.patch",
      [
        "diff --git a/b.js b/b.js",
        "--- a/b.js",
        "+++ b/b.js",
        "@@ -1 +1 @@",
        "-export function beta() { return 2; }",
        "+export function beta() { return 20; }",
        "",
      ].join("\n"),
    );
    const conflictPatchA = writePatch(
      "conflict-a.patch",
      [
        "diff --git a/shared.js b/shared.js",
        "--- a/shared.js",
        "+++ b/shared.js",
        "@@ -1 +1 @@",
        "-export function greet(name) { return 'hi ' + name; }",
        "+export function greet(name) { return 'hello ' + name; }",
        "",
      ].join("\n"),
    );
    const conflictPatchB = writePatch(
      "conflict-b.patch",
      [
        "diff --git a/shared.js b/shared.js",
        "--- a/shared.js",
        "+++ b/shared.js",
        "@@ -1 +1 @@",
        "-export function greet(name) { return 'hi ' + name; }",
        "+export function greet(name) { return 'hey ' + name; }",
        "",
      ].join("\n"),
    );
    // Semantic conflict: disjoint files merge cleanly, yet combined verifier fails
    const semPatchA = writePatch(
      "sem-a.patch",
      [
        "diff --git a/a.js b/a.js",
        "--- a/a.js",
        "+++ b/a.js",
        "@@ -1 +1 @@",
        "-export function alpha() { return 1; }",
        "+export function alpha() { return 999; }",
        "",
      ].join("\n"),
    );

    const makeUsage = (inTok: number, outTok: number, cost: number) => ({
      uncachedInputTokens: inTok,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      outputTokens: outTok,
      reasoningOutputTokens: 0,
      reasoningIncludedInOutput: true,
      costUsd: cost,
      costProvenance: "estimated",
    });

    const singleScript = [
      { taskId: "task-clean", role: "solo", patchFile: cleanPatchA, wallClockMs: 1000, usage: makeUsage(100, 50, 0.01) },
      { taskId: "task-conflict", role: "solo", patchFile: conflictPatchA, wallClockMs: 1200, usage: makeUsage(120, 60, 0.012) },
      { taskId: "task-semantic", role: "solo", patchFile: cleanPatchA, wallClockMs: 1100, usage: makeUsage(110, 55, 0.011) },
    ];
    const multiScript = [
      { taskId: "task-clean", role: "worker", workerIndex: 0, patchFile: cleanPatchA, wallClockMs: 600, branchCheckPassed: true, usage: makeUsage(80, 40, 0.008) },
      { taskId: "task-clean", role: "worker", workerIndex: 1, patchFile: cleanPatchB, wallClockMs: 650, branchCheckPassed: true, usage: makeUsage(80, 40, 0.008) },
      { taskId: "task-conflict", role: "worker", workerIndex: 0, patchFile: conflictPatchA, wallClockMs: 700, branchCheckPassed: true, usage: makeUsage(90, 45, 0.009) },
      { taskId: "task-conflict", role: "worker", workerIndex: 1, patchFile: conflictPatchB, wallClockMs: 720, branchCheckPassed: true, usage: makeUsage(90, 45, 0.009) },
      { taskId: "task-semantic", role: "worker", workerIndex: 0, patchFile: semPatchA, wallClockMs: 750, branchCheckPassed: true, claimedSuccess: true, usage: makeUsage(100, 50, 0.01) },
      { taskId: "task-semantic", role: "worker", workerIndex: 1, patchFile: cleanPatchB, wallClockMs: 700, branchCheckPassed: true, claimedSuccess: true, usage: makeUsage(90, 45, 0.009) },
    ];

    fs.writeFileSync(path.join(workDir, "single.json"), JSON.stringify(singleScript, null, 2), "utf8");
    fs.writeFileSync(path.join(workDir, "multi.json"), JSON.stringify(multiScript, null, 2), "utf8");

    const writeTaskYaml = (id: string, coupling: string, verifierExpr: string): string => {
      const filename = `${id}.yaml`;
      const yaml = [
        `schemaVersion: "1.0.0"`,
        `id: "${id}"`,
        `title: "${id}"`,
        `repoId: "fixture-repo"`,
        `repoPath: "repo"`,
        `baseCommit: "${baseSha}"`,
        `coupling: "${coupling}"`,
        `difficulty: "easy"`,
        `language: "javascript"`,
        `prompt: "Run ${id}"`,
        `verifier:`,
        `  command: "${process.execPath.replace(/\\/g, "/")}"`,
        `  args:`,
        `    - "-e"`,
        `    - "${verifierExpr}"`,
        `  timeoutSec: 30`,
        `  envAllowlist: []`,
        `  expectedExitCode: 0`,
        "",
      ].join("\n");
      fs.writeFileSync(path.join(workDir, filename), yaml, "utf8");
      return filename;
    };

    const tClean = writeTaskYaml(
      "task-clean",
      "disjoint",
      "import('./a.js').then(m=>process.exit(m.alpha()===10?0:1))",
    );
    const tConflict = writeTaskYaml(
      "task-conflict",
      "hotspot",
      "import('./shared.js').then(m=>process.exit(m.greet('x')==='hello x'?0:1))",
    );
    const tSemantic = writeTaskYaml(
      "task-semantic",
      "shared-interface",
      "import('./a.js').then(m=>process.exit(m.alpha()===10?0:1))",
    );

    const suiteYaml = [
      `schemaVersion: "1.0.0"`,
      `id: "cli-e2e-suite"`,
      `name: "CLI E2E Fixture Suite"`,
      `description: "Verifies clean merge, text conflict, and semantic conflict"`,
      `fairnessMode: "budget-matched"`,
      `baselineConfigId: "single-agent"`,
      `trialsPerTask: 1`,
      `seed: 20261219`,
      `tasks:`,
      `  - "${tClean}"`,
      `  - "${tConflict}"`,
      `  - "${tSemantic}"`,
      `configs:`,
      `  - id: "single-agent"`,
      `    label: "Single"`,
      `    strategy: "single"`,
      `    agentCount: 1`,
      `    adapter: "fixture"`,
      `    model: "fixture-model"`,
      `    provider: "fixture"`,
      `    fixture:`,
      `      scriptFile: "single.json"`,
      `  - id: "multi-agent-2"`,
      `    label: "Multi 2"`,
      `    strategy: "parallel-worktrees"`,
      `    agentCount: 2`,
      `    adapter: "fixture"`,
      `    model: "fixture-model"`,
      `    provider: "fixture"`,
      `    fixture:`,
      `      scriptFile: "multi.json"`,
      "",
    ].join("\n");
    const suitePath = path.join(workDir, "suite.yaml");
    fs.writeFileSync(suitePath, suiteYaml, "utf8");

    const runRes = await runCli([
      "run",
      suitePath,
      "--out",
      outDir,
      "--git-bin",
      getGitBin(),
      "--bootstrap",
      "500",
    ]);
    expect(runRes.exitCode).toBe(0);

    const resultPath = path.join(outDir, "result.json");
    expect(fs.existsSync(resultPath)).toBe(true);
    const result = BenchmarkResultSchema.parse(JSON.parse(fs.readFileSync(resultPath, "utf8")));

    const singleClean = result.trials.find(
      (t) => t.configId === "single-agent" && t.taskId === "task-clean",
    );
    const multiClean = result.trials.find(
      (t) => t.configId === "multi-agent-2" && t.taskId === "task-clean",
    );
    const multiConflict = result.trials.find(
      (t) => t.configId === "multi-agent-2" && t.taskId === "task-conflict",
    );
    const multiSemantic = result.trials.find(
      (t) => t.configId === "multi-agent-2" && t.taskId === "task-semantic",
    );

    expect(singleClean?.status).toBe("pass");
    expect(multiClean?.status).toBe("pass");
    expect(multiConflict?.status).toBe("conflict");
    expect(multiSemantic?.status).toBe("semantic-conflict");

    // Report generation
    const reportDir = path.join(workDir, "reports");
    const reportRes = await runCli(["report", resultPath, "--out", reportDir, "--format", "all"]);
    expect(reportRes.exitCode).toBe(0);
    expect(fs.existsSync(path.join(reportDir, "report.html"))).toBe(true);
    expect(fs.existsSync(path.join(reportDir, "report.md"))).toBe(true);

    // Export all 4 formats
    for (const [format, filename] of [
      ["junit", "junit.xml"],
      ["swebench", "predictions.jsonl"],
      ["otel", "otel.jsonl"],
      ["json", "export.json"],
    ] as const) {
      const exportPath = path.join(workDir, filename);
      const exportRes = await runCli(["export", resultPath, "--format", format, "--out", exportPath]);
      expect(exportRes.exitCode).toBe(0);
      expect(fs.existsSync(exportPath)).toBe(true);
      expect(fs.statSync(exportPath).size).toBeGreaterThan(0);
    }
  }, 60_000);

  it("preserves costUsd=null and costProvenance='unknown' on fixture trials without inventing $0.00", async () => {
    const workDir = makeTempDir("sb-fixture-cost-");
    const repoDir = path.join(workDir, "repo");
    const outDir = path.join(workDir, "out");
    fs.mkdirSync(repoDir, { recursive: true });

    await runGit(repoDir, ["init", "-b", "main"]);
    fs.writeFileSync(path.join(repoDir, "index.txt"), "base\n", "utf8");
    await runGit(repoDir, ["add", "."]);
    await runGit(repoDir, ["commit", "-m", "base"]);
    const baseSha = await runGit(repoDir, ["rev-parse", "HEAD"]);

    const steps = [
      { taskId: "task-cost-null", role: "solo", wallClockMs: 100 },
      { taskId: "task-cost-null", role: "worker", workerIndex: 0, wallClockMs: 80 },
      { taskId: "task-cost-null", role: "worker", workerIndex: 1, wallClockMs: 90 },
    ];
    fs.writeFileSync(path.join(workDir, "steps.json"), JSON.stringify(steps, null, 2), "utf8");

    const taskYaml = [
      `schemaVersion: "1.0.0"`,
      `id: "task-cost-null"`,
      `title: "Unknown cost check"`,
      `repoId: "repo-cost"`,
      `repoPath: "repo"`,
      `baseCommit: "${baseSha}"`,
      `coupling: "disjoint"`,
      `difficulty: "easy"`,
      `language: "text"`,
      `prompt: "noop"`,
      `verifier:`,
      `  command: "${process.execPath.replace(/\\/g, "/")}"`,
      `  args: ["-e", "process.exit(0)"]`,
      `  timeoutSec: 30`,
      `  envAllowlist: []`,
      `  expectedExitCode: 0`,
      "",
    ].join("\n");
    fs.writeFileSync(path.join(workDir, "task.yaml"), taskYaml, "utf8");

    const suiteYaml = [
      `schemaVersion: "1.0.0"`,
      `id: "unknown-cost-suite"`,
      `name: "Unknown Cost Fixture Suite"`,
      `description: "Ensures fixture trials preserve null/unknown cost"`,
      `fairnessMode: "budget-matched"`,
      `baselineConfigId: "single-agent"`,
      `trialsPerTask: 1`,
      `seed: 42`,
      `tasks: ["task.yaml"]`,
      `configs:`,
      `  - id: "single-agent"`,
      `    label: "Single"`,
      `    strategy: "single"`,
      `    agentCount: 1`,
      `    adapter: "fixture"`,
      `    model: "fixture-model"`,
      `    provider: "fixture"`,
      `    fixture:`,
      `      scriptFile: "steps.json"`,
      `  - id: "multi-agent-2"`,
      `    label: "Multi 2"`,
      `    strategy: "parallel-worktrees"`,
      `    agentCount: 2`,
      `    adapter: "fixture"`,
      `    model: "fixture-model"`,
      `    provider: "fixture"`,
      `    fixture:`,
      `      scriptFile: "steps.json"`,
      "",
    ].join("\n");
    const suitePath = path.join(workDir, "suite.yaml");
    fs.writeFileSync(suitePath, suiteYaml, "utf8");

    const runRes = await runCli([
      "run",
      suitePath,
      "--out",
      outDir,
      "--git-bin",
      getGitBin(),
      "--bootstrap",
      "100",
    ]);
    expect(runRes.exitCode).toBe(0);

    const result = BenchmarkResultSchema.parse(
      JSON.parse(fs.readFileSync(path.join(outDir, "result.json"), "utf8")),
    );
    expect(result.trials.length).toBeGreaterThanOrEqual(2);
    for (const trial of result.trials) {
      expect(trial.totalUsage.costUsd).toBeNull();
      expect(trial.totalUsage.costProvenance).toBe("unknown");
    }
    for (const cfg of result.aggregates.byConfig) {
      expect(cfg.costComplete).toBe(false);
      expect(cfg.costPerResolvedTaskUsd).toBeNull();
    }
  }, 60_000);

  it("reports distinct runA and runB manifestHash values when comparing two different results", async () => {
    const dir = makeTempDir("sb-compare-two-");
    const fileA = path.join(dir, "run-a.json");
    const fileB = path.join(dir, "run-b.json");

    await runCli(["demo-data", "--seed", "1", "--out", fileA]);
    await runCli(["demo-data", "--seed", "2", "--out", fileB]);

    const resultA = BenchmarkResultSchema.parse(JSON.parse(fs.readFileSync(fileA, "utf8")));
    const resultB = BenchmarkResultSchema.parse(JSON.parse(fs.readFileSync(fileB, "utf8")));
    expect(resultA.manifest.manifestHash).not.toBe(resultB.manifest.manifestHash);

    const cmpRes = await runCli([
      "compare",
      fileA,
      fileB,
      "--include-synthetic",
      "--format",
      "json",
    ]);
    expect(cmpRes.exitCode).toBe(0);

    const parsed = JSON.parse(cmpRes.stdout) as {
      mode: string;
      runA: { manifestHash: string };
      runB: { manifestHash: string };
    };
    expect(parsed.mode).toBe("two-run-diff");
    expect(parsed.runA.manifestHash).toBe(resultA.manifest.manifestHash);
    expect(parsed.runB.manifestHash).toBe(resultB.manifest.manifestHash);
    expect(parsed.runA.manifestHash).not.toBe(parsed.runB.manifestHash);
  });

  it("attributes Markdown comparisons and warns when either run is underpowered", async () => {
    const dir = makeTempDir("sb-compare-power-");
    const underpowered = path.join(dir, "underpowered.json");
    const powered = path.join(dir, "powered.json");
    const fixture = BenchmarkResultSchema.parse(
      JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "data/demo/synthetic-suite.json"), "utf8")),
    );
    expect(fixture.aggregates.underpowered).toBe(true);
    fs.writeFileSync(underpowered, JSON.stringify(fixture));
    fs.writeFileSync(powered, JSON.stringify({
      ...fixture,
      aggregates: { ...fixture.aggregates, underpowered: false, underpoweredReasons: [] },
    }));

    const compareMarkdown = async (...files: string[]) => {
      const { stdout } = await runCli([
        "compare",
        ...files,
        "--include-synthetic",
        "--format",
        "markdown",
      ]);
      const attribution = "[vitronium/swarmbench](https://github.com/vitronium/swarmbench)";
      expect(stdout.split(attribution)).toHaveLength(2);
      expect(stdout.trimEnd().split("\n").at(-1)).toContain(attribution);
      expect(stdout).toMatch(/^> NOTICE:/m);
      return stdout.split("\n").filter((line) => line.startsWith("> Warning: Underpowered comparison"));
    };

    expect(await compareMarkdown(underpowered)).toHaveLength(1);
    for (const [a, b, warned] of [
      [underpowered, powered, ["Run A"]],
      [powered, underpowered, ["Run B"]],
      [underpowered, underpowered, ["Run A", "Run B"]],
      [powered, powered, []],
    ] as const) {
      const warnings = await compareMarkdown(a, b);
      expect(warnings).toHaveLength(warned.length === 0 ? 0 : 1);
      expect(["Run A", "Run B"].filter((label) => warnings[0]?.includes(label))).toEqual(warned);
    }
  });

  it("exits with code 2 when run is invoked with --concurrency 2", async () => {
    const res = await runCli(["run", "fixtures/demo-suite.yaml", "--concurrency", "2"], {
      expectFail: true,
    });
    expect(res.exitCode).toBe(2);
  });

  it("loads patches from --patches-dir for swebench export and rejects unsafe paths", async () => {
    const dir = makeTempDir("sb-export-patches-");
    const resultPath = path.join(dir, "result.json");
    const patchesDir = path.join(dir, "patches");
    const outFile = path.join(dir, "predictions.jsonl");
    fs.mkdirSync(patchesDir, { recursive: true });

    const fixture = BenchmarkResultSchema.parse(
      JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "data/demo/synthetic-suite.json"), "utf8")),
    );
    const firstTrial = fixture.trials[0]!;
    const patchBody = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n";
    fs.writeFileSync(path.join(patchesDir, `${firstTrial.trialId}.patch`), patchBody, "utf8");
    fs.writeFileSync(resultPath, JSON.stringify(fixture), "utf8");

    const okRes = await runCli([
      "export",
      resultPath,
      "--format",
      "swebench",
      "--patches-dir",
      patchesDir,
      "--out",
      outFile,
    ]);
    expect(okRes.exitCode).toBe(0);
    const firstLine = fs.readFileSync(outFile, "utf8").trim().split("\n")[0]!;
    const parsed = JSON.parse(firstLine) as { instance_id: string; model_patch: string };
    expect(parsed.instance_id).toBe(`${firstTrial.taskId}__t${firstTrial.trialIndex}`);
    expect(parsed.model_patch).toBe(patchBody);

    const badRes = await runCli(
      ["export", resultPath, "--format", "swebench", "--patches-dir", "\\\\server\\share", "--out", outFile],
      { expectFail: true },
    );
    expect(badRes.exitCode).not.toBe(0);
  });
});
