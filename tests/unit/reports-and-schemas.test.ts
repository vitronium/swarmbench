import { describe, expect, it } from "vitest";
import {
  DEFAULT_DEMO_SEED,
  generateSyntheticSuite,
  renderHtmlReport,
  renderJUnitXml,
  renderMarkdownReport,
  renderOtelJsonl,
  renderSweBenchJsonl,
  type BenchmarkResult,
  type PricingTable,
} from "@swarmbench/core";
import { buildJsonSchemas, canonicalizeJson, computePricingSha256, sha256Hex } from "@swarmbench/core/node";

function parseSimpleBalancedXml(xml: string): void {
  const withoutDecl = xml.replace(/<\?xml[\s\S]*?\?>/g, "");
  const tagRegex = /<\/?([A-Za-z_][\w:.-]*)(?:\s[^<>]*?)?\/?>/g;
  const stack: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(withoutDecl)) !== null) {
    const token = match[0];
    const name = match[1];
    if (!name) continue;
    if (token.endsWith("/>")) continue;
    if (token.startsWith("</")) {
      const top = stack.pop();
      expect(top).toBe(name);
    } else {
      stack.push(name);
    }
  }
  expect(stack).toEqual([]);
}

describe("JSON Schemas (Draft 2020-12)", () => {
  it("emits Draft 2020-12 JSON Schemas for task, suite, result, and pricing", () => {
    const schemas = buildJsonSchemas();
    for (const key of [
      "task.schema.json",
      "suite.schema.json",
      "result.schema.json",
      "pricing.schema.json",
    ] as const) {
      const schema = schemas[key] as Record<string, unknown>;
      expect(schema).toBeDefined();
      expect(String(schema.$schema)).toContain("2020-12");
      expect(schema.type).toBe("object");
    }
  });
});

describe("RFC 8785 JCS canonicalization and SHA-256 digests", () => {
  it("produces identical canonical JSON and SHA-256 regardless of object key order", () => {
    const a = { z: [1, { b: true, a: "x" }], a: 42, m: null };
    const b = { a: 42, m: null, z: [1, { a: "x", b: true }] };

    const canonA = canonicalizeJson(a);
    const canonB = canonicalizeJson(b);
    expect(canonA).toBe(canonB);
    expect(sha256Hex(canonA)).toBe(sha256Hex(canonB));
    expect(sha256Hex(canonA)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("computes pricing sha256 independently of the sha256 field itself", () => {
    const base: PricingTable = {
      schemaVersion: "1.0.0",
      asOf: "2026-12-01",
      source: "test",
      sha256: "a".repeat(64),
      currency: "USD",
      models: {
        m1: {
          provider: "anthropic",
          inputPer1MTokensUsd: 3,
          cacheReadPer1MTokensUsd: 0.3,
          cacheCreationPer1MTokensUsd: 3.75,
          outputPer1MTokensUsd: 15,
          reasoningPer1MTokensUsd: null,
        },
      },
    };
    const sameWithDifferentHash: PricingTable = { ...base, sha256: "b".repeat(64) };
    const modifiedPrice: PricingTable = {
      ...base,
      models: {
        m1: { ...base.models.m1!, outputPer1MTokensUsd: 20 },
      },
    };

    expect(computePricingSha256(base)).toBe(computePricingSha256(sameWithDifferentHash));
    expect(computePricingSha256(base)).not.toBe(computePricingSha256(modifiedPrice));
  });
});

describe("report renderers and exporters", () => {
  const result = generateSyntheticSuite({ seed: DEFAULT_DEMO_SEED });

  it("renders offline single-file HTML with no external fetches, inline SVGs, and disambiguation", () => {
    const html = renderHtmlReport(result);
    expect(html.toLowerCase()).toContain("<!doctype html>");
    expect(html).toContain("<svg");
    expect(html).toContain("SIMULATED DEMO DATA");
    expect(html).toContain("ying1973/SwarmBench");
    expect(html).toContain("x66ccff/swarmbench");

    // No external resource loads via script/link/img/@import
    expect(html).not.toMatch(/<script[^>]+src\s*=\s*["']https?:\/\//i);
    expect(html).not.toMatch(/<link[^>]+href\s*=\s*["']https?:\/\//i);
    expect(html).not.toMatch(/<img[^>]+src\s*=\s*["']https?:\/\//i);
    expect(html).not.toMatch(/@import\s+(?:url\()?["']?https?:\/\//i);
  });

  it("adds an escaped CRLF warning only when present in the Markdown manifest", () => {
    const plain = renderMarkdownReport(result);
    expect(plain).not.toContain("CRLF Warning");
    expect(plain.endsWith(`\`bootstrapIterations\`: \`${result.manifest.bootstrapIterations}\`\n`)).toBe(true);

    const manifest = { ...result.manifest, crlfWarning: "a|b\r\n<repo>" };
    const md = renderMarkdownReport({ ...result, manifest });
    expect(md).toBe(plain + "- **CRLF Warning:** a\\|b &lt;repo&gt;\n");
  });

  it("enforces < 950 KiB cap on Markdown reports with explicit truncation notice", () => {
    const baseTask = result.tasks[0]!;
    const hugeTasks = Array.from({ length: 12000 }, (_, i) => ({
      ...baseTask,
      id: `huge-task-${i}-${"x".repeat(48)}`,
      repoId: `repo-overflow-${i % 20}-${"r".repeat(24)}`,
    }));
    const hugeResult: BenchmarkResult = {
      ...result,
      tasks: hugeTasks,
    };

    const md = renderMarkdownReport(hugeResult);
    const bytes = Buffer.byteLength(md, "utf8");
    expect(bytes).toBeLessThan(950 * 1024);
    expect(md.toLowerCase()).toContain("truncat");

    const crlfWarning = "界".repeat(1000);
    const warned = renderMarkdownReport({
      ...hugeResult,
      manifest: { ...result.manifest, crlfWarning },
    });
    expect(Buffer.byteLength(warned, "utf8")).toBeLessThanOrEqual(950 * 1024);
    expect(warned).toContain("Task appendix truncated");
    expect(warned).toContain(crlfWarning);
  });

  it("renders well-formed JUnit XML with escaped special characters", () => {
    const mutated: BenchmarkResult = {
      ...result,
      trials: result.trials.map((t, idx) =>
        idx === 0
          ? {
              ...t,
              status: "fail" as const,
              passed: false,
              errorMessage: `Assertion <a & b> "quoted" 'single'`,
            }
          : t,
      ),
    };
    const xml = renderJUnitXml(mutated);
    expect(xml).toContain("<?xml");
    expect(xml).toContain("<testsuites");
    expect(xml).toContain("<testcase");
    expect(xml).toContain("&lt;a &amp; b&gt;");
    expect(xml).not.toContain("<a & b>");
    parseSimpleBalancedXml(xml);
  });

  it("renders valid SWE-bench JSONL with instance_id, model_name_or_path, and model_patch", () => {
    const jsonl = renderSweBenchJsonl(result, {
      "task-01__single-agent__t0": "diff --git a/a.ts b/a.ts\n",
    });
    const lines = jsonl.trim().split("\n");
    expect(lines.length).toBe(result.trials.length);

    for (const line of lines) {
      const record = JSON.parse(line) as Record<string, unknown>;
      expect(typeof record.instance_id).toBe("string");
      expect(typeof record.model_name_or_path).toBe("string");
      expect(typeof record.model_patch).toBe("string");
    }
  });

  it("renders valid OpenTelemetry gen_ai.* JSONL records", () => {
    const jsonl = renderOtelJsonl(result);
    const lines = jsonl.trim().split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(result.trials.length);

    for (const line of lines) {
      const span = JSON.parse(line) as { attributes?: Record<string, unknown> };
      const attrs = span.attributes ?? (span as Record<string, unknown>);
      expect(typeof attrs["gen_ai.operation.name"]).toBe("string");
      expect(typeof attrs["gen_ai.provider.name"]).toBe("string");
      expect(typeof attrs["gen_ai.request.model"]).toBe("string");
      expect(typeof attrs["gen_ai.usage.input_tokens"]).toBe("number");
      expect(typeof attrs["gen_ai.usage.output_tokens"]).toBe("number");
    }
  });
});
