#!/usr/bin/env node
import { Command, CommanderError } from "commander";
import { runCompareCommand } from "./commands/compare.js";
import { runDemoDataCommand } from "./commands/demo-data.js";
import { runExportCommand } from "./commands/export.js";
import { runInitCommand } from "./commands/init.js";
import { runReportCommand } from "./commands/report.js";
import { runRunCommand } from "./commands/run.js";
import { runSchemaCommand } from "./commands/schema.js";
import { runValidateCommand } from "./commands/validate.js";
import {
  classifyErrorExitCode,
  EXIT_OK,
  EXIT_USAGE,
} from "./util/exit-codes.js";
import { formatError, sanitizeCliText } from "./util/format.js";

function buildProgram(): Command {
  const program = new Command();

  program
    .name("swarmbench")
    .description(
      "Paired 1-agent vs N-agent coding benchmark platform on isolated git worktrees (vitronium/swarmbench).",
    )
    .version("0.1.0")
    .showHelpAfterError("(run with --help for usage)")
    .exitOverride();

  program
    .command("init [dir]")
    .description("Scaffold a minimal runnable fixture suite, task YAML, patches, and local README.")
    .option("--force", "Overwrite existing starter files", false)
    .action(async (dir: string | undefined, opts: { force?: boolean }) => {
      await runInitCommand(dir, opts);
    });

  program
    .command("validate <path>")
    .description("Validate a task, suite, result, or pricing file strictly against v1.0.0 schemas.")
    .option("--kind <kind>", "Explicit schema kind: task | suite | result | pricing")
    .action(async (filePath: string, opts: { kind?: string }) => {
      await runValidateCommand(filePath, opts);
    });

  program
    .command("run <suite.yaml>")
    .description("Run paired trials on isolated git worktrees and write result.json + manifest.json.")
    .option("--out <dir>", "Output directory for run artifacts")
    .option("--worktree-root <dir>", "Short root directory for detached git worktrees")
    .option("--git-bin <path>", "Explicit path to git binary (overrides SWARMBENCH_GIT_BIN and PATH)")
    .option("--allow-command-adapter", "Explicitly permit executing external command adapters", false)
    .option("--provenance <provenance>", "Run provenance: local-run | ci-verified | imported", "local-run")
    .option("--bootstrap <n>", "Paired/cluster bootstrap iterations (100..200000)", "10000")
    .option("--keep-worktrees-on-error", "Preserve failed worktrees for debugging", false)
    .option("--only-tasks <ids>", "Comma-separated subset of task IDs to run")
    .option("--only-configs <ids>", "Comma-separated subset of config IDs to run")
    .option("--concurrency <n>", "Concurrent trial executions (only 1 supported in v0.1)", "1")
    .option("--pricing <file>", "Optional pricing table JSON override")
    .option("--report", "Generate report.html and report.md immediately after run", false)
    .option("--fail-on-regression", "Exit 1 if any comparator has paretoTag === 'single-dominates'", false)
    .action(async (suitePath: string, opts: Parameters<typeof runRunCommand>[1]) => {
      await runRunCommand(suitePath, opts);
    });

  program
    .command("compare <resultA.json> [resultB.json]")
    .description("Compare configurations within one run, or diff two result JSON files.")
    .option("--baseline <id>", "Override baseline config ID for single-file comparison")
    .option("--format <format>", "Output format: text | json | markdown", "text")
    .option("--include-synthetic", "Allow synthetic demo records in comparison", false)
    .action(
      async (
        resultA: string,
        resultB: string | undefined,
        opts: Parameters<typeof runCompareCommand>[2],
      ) => {
        await runCompareCommand(resultA, resultB, opts);
      },
    );

  program
    .command("report <result.json>")
    .description("Generate self-contained offline HTML and/or GFM Markdown reports.")
    .option("--out <dir>", "Output directory for generated reports", "reports")
    .option("--format <format>", "Report format: html | markdown | all", "all")
    .option("--include-synthetic", "Acknowledge synthetic provenance without stderr warning", false)
    .action(async (resultPath: string, opts: Parameters<typeof runReportCommand>[1]) => {
      await runReportCommand(resultPath, opts);
    });

  program
    .command("export <result.json>")
    .description("Export CI and interoperability artifacts (JUnit XML, SWE-bench JSONL, OTel JSONL, JSON).")
    .option("--format <format>", "Export format: junit | swebench | otel | json", "json")
    .option("--out <file>", "Destination file path")
    .option("--patches-dir <dir>", "Directory containing <trialId>.patch files for swebench export")
    .action(async (resultPath: string, opts: Parameters<typeof runExportCommand>[1]) => {
      await runExportCommand(resultPath, opts);
    });

  program
    .command("schema")
    .description("Emit Draft 2020-12 JSON Schemas into schemas/*.schema.json or verify zero drift.")
    .option("--out <dir>", "Output directory for schema files", "schemas")
    .option("--check", "Verify existing schema files match generated output without writing", false)
    .action(async (opts: { out?: string; check?: boolean }) => {
      await runSchemaCommand(opts);
    });

  program
    .command("demo-data")
    .description("Deterministically emit data/demo/synthetic-suite.json or verify zero drift.")
    .option("--out <file>", "Output JSON path", "data/demo/synthetic-suite.json")
    .option("--seed <uint32>", "Deterministic PRNG seed (unsigned 32-bit integer)")
    .option("--check", "Verify existing file matches generated output without writing", false)
    .action(async (opts: { out?: string; seed?: string; check?: boolean }) => {
      await runDemoDataCommand(opts);
    });

  return program;
}

async function main(): Promise<void> {
  const program = buildProgram();
  try {
    await program.parseAsync(process.argv);
    process.exitCode = EXIT_OK;
  } catch (err) {
    if (err instanceof CommanderError) {
      if (err.code === "commander.helpDisplayed" || err.code === "commander.version") {
        process.exitCode = EXIT_OK;
        return;
      }
      process.exitCode = EXIT_USAGE;
      return;
    }

    const code = classifyErrorExitCode(err);
    const message =
      err instanceof Error ? sanitizeCliText(err.message, 2000) : sanitizeCliText(String(err), 2000);
    process.stderr.write(`${formatError(`error: ${message}`)}\n`);
    if (process.env.SWARMBENCH_DEBUG === "1" && err instanceof Error && err.stack) {
      process.stderr.write(`${err.stack}\n`);
    }
    process.exitCode = code;
  }
}

void main();
