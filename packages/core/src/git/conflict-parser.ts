import type { ConflictCategory, MergeConflictFile } from "../schema/index.js";

/** Exact lowercase basename set for manifest and lockfile classification. */
export const MANIFEST_LOCKFILE_NAMES: ReadonlySet<string> = new Set([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "cargo.toml",
  "uv.lock",
  "poetry.lock",
  "pipfile.lock",
  "pdm.lock",
  "pyproject.toml",
  "go.sum",
  "go.mod",
  "composer.json",
  "composer.lock",
  "gemfile.lock",
  "flake.lock",
  "mix.lock",
  "pubspec.lock",
  "gradle.lockfile",
]);

function stripControlChars(input: string, maxLen = 1000): string {
  // Remove ASCII C0 (except tab) and DEL control chars without using node deps.
  let out = "";
  for (let i = 0; i < input.length && out.length < maxLen; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x0a || code === 0x0d || code === 0x09 || (code >= 0x20 && code !== 0x7f)) {
      out += input[i] ?? "";
    }
  }
  return out.trim();
}

export function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isManifestOrLockfile(filePath: string): boolean {
  const normalized = normalizePosixPath(filePath);
  const slashIdx = normalized.lastIndexOf("/");
  const base = (slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized).toLowerCase();
  return MANIFEST_LOCKFILE_NAMES.has(base);
}

export function classifyConflictCategory(message: string): ConflictCategory {
  const lower = message.toLowerCase();
  if (lower.includes("conflict (content)")) {
    return "content";
  }
  if (lower.includes("conflict (modify/delete)")) {
    return "modify/delete";
  }
  if (lower.includes("conflict (add/add)")) {
    return "add/add";
  }
  if (lower.includes("conflict (rename/delete)")) {
    return "rename/delete";
  }
  if (lower.includes("conflict (rename/rename)")) {
    return "rename/rename";
  }
  if (
    lower.includes("conflict (file/directory)") ||
    lower.includes("conflict (directory/file)")
  ) {
    return "directory/file";
  }
  return "other";
}

export interface ParsedMergeTreeResult {
  mergedTreeOid: string | null;
  files: MergeConflictFile[];
}

const HEX_OID_RE = /^[0-9a-f]{40,64}$/i;

/**
 * Pure parser for:
 * `git merge-tree --write-tree -z --name-only --messages --merge-base=<baseSha> <branchA> <branchB>`
 *
 * Zero `node:*` imports so it can be shared by both browser and Node entrypoints.
 */
export function parseMergeTreeOutput(
  stdout: string,
  exitCode: number,
  _baseSha: string,
  betweenBranches: [string, string],
): ParsedMergeTreeResult {
  if (stdout.length === 0) {
    return { mergedTreeOid: null, files: [] };
  }

  const tokens = stdout.split("\0");
  const firstToken = (tokens[0] ?? "").trim();
  const oid = HEX_OID_RE.test(firstToken) ? firstToken.toLowerCase() : null;

  if (exitCode === 0) {
    return { mergedTreeOid: oid, files: [] };
  }

  // Tokens 1..k before the first empty token are conflicted paths (--name-only).
  const conflictedPaths: string[] = [];
  let cursor = 1;
  while (cursor < tokens.length) {
    const token = tokens[cursor] ?? "";
    cursor += 1;
    if (token === "") {
      break;
    }
    const clean = normalizePosixPath(stripControlChars(token, 1024));
    if (clean.length > 0) {
      conflictedPaths.push(clean);
    }
  }

  // Remaining tokens are informational conflict messages (e.g. "CONFLICT (content): Merge conflict in foo.ts").
  const messages: string[] = [];
  while (cursor < tokens.length) {
    const raw = tokens[cursor] ?? "";
    cursor += 1;
    const msg = stripControlChars(raw, 1000);
    if (msg.length > 0) {
      messages.push(msg);
    }
  }

  const files: MergeConflictFile[] = conflictedPaths.map((filePath) => {
    const matched = findMessageForPath(messages, filePath);
    return {
      path: filePath,
      category: matched ? classifyConflictCategory(matched) : "other",
      isManifestOrLockfile: isManifestOrLockfile(filePath),
      message: matched ?? `CONFLICT: ${filePath}`,
      betweenBranches: [betweenBranches[0], betweenBranches[1]],
    };
  });

  // Fallback: if git emitted CONFLICT messages without listing paths (rare edge case)
  if (files.length === 0) {
    for (const msg of messages) {
      if (msg.toLowerCase().includes("conflict")) {
        const extracted = extractPathFromMessage(msg);
        const filePath = extracted ?? "unknown";
        files.push({
          path: normalizePosixPath(filePath),
          category: classifyConflictCategory(msg),
          isManifestOrLockfile: isManifestOrLockfile(filePath),
          message: msg,
          betweenBranches: [betweenBranches[0], betweenBranches[1]],
        });
      }
    }
  }

  return { mergedTreeOid: oid, files };
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMessageForPath(messages: readonly string[], filePath: string): string | undefined {
  const escaped = escapeRegex(filePath);
  const boundaryRe = new RegExp(`(?:^|[\\s"'\\\`(])${escaped}(?:$|[\\s"'\\\`:,)])`);

  // Pass 1: exact path boundary matches (prevents src/a.ts matching src/a.ts.bak).
  const exactConflict = messages.find(
    (m) => m.toLowerCase().includes("conflict") && boundaryRe.test(m),
  );
  if (exactConflict) {
    return exactConflict;
  }
  const exactAny = messages.find((m) => boundaryRe.test(m));
  if (exactAny) {
    return exactAny;
  }

  // Pass 2: substring fallback only when no boundary match exists.
  const subConflict = messages.find(
    (m) => m.toLowerCase().includes("conflict") && m.includes(filePath),
  );
  if (subConflict) {
    return subConflict;
  }
  return messages.find((m) => m.includes(filePath));
}

function extractPathFromMessage(msg: string): string | null {
  const inMatch = msg.match(/\bin\s+([^\s]+)\s*$/);
  if (inMatch?.[1]) {
    return inMatch[1];
  }
  return null;
}
