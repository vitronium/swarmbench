# Offline Fixture Suite

This directory contains deterministic, network-free fixture assets exercising all three primary `swarmbench` multi-agent outcomes:

1. **`fixture-clean-disjoint`** (`coupling: disjoint`) — `worker0-disjoint.patch` (`src/format.js`) and `worker1-disjoint.patch` (`src/math.js`) merge cleanly and pass `verify.mjs disjoint`.
2. **`fixture-text-conflict`** (`coupling: hotspot`) — `worker0-conflict.patch` and `worker1-conflict.patch` both edit line 3 of `src/router.js`, triggering a `content` merge conflict in `git merge-tree`.
3. **`fixture-semantic-conflict`** (`coupling: shared-interface`) — `worker0-semantic.patch` changes `src/api.js` to return `{ items, nextCursor: null }` while `worker1-semantic.patch` changes `src/client.js` to read `res.total`. Git merges cleanly, both workers report `branchCheckPassed: true`, and `verify.mjs semantic` fails — triggering `status: "semantic-conflict"`.

Token usage values in `steps.json` are clearly labeled fixture constants (`costProvenance: "unknown"`, `costUsd: null`) and are **not** empirical measurements.

## Initializing a Local Fixture Git Repo

No nested `.git` directory is committed inside `fixtures/` (`repoPath: "./repo"` in `fixtures/tasks/*.yaml` resolves relative to the suite directory `fixtures/`). To run `demo-suite.yaml` locally against a real temporary git repo:

### POSIX (`bash`)

```bash
# POSIX / bash (from repo root)
cp -r fixtures/base-repo fixtures/repo
git -C fixtures/repo init -b main
git -C fixtures/repo config user.email "fixture@example.invalid"
git -C fixtures/repo config user.name "Fixture Bot"
git -C fixtures/repo add .
git -C fixtures/repo commit -m "chore: fixture base commit"
sha="$(git -C fixtures/repo rev-parse HEAD)"
echo "Replace baseCommit in fixtures/tasks/*.yaml with: $sha"
```

Then run:

```bash
node packages/cli/dist/index.js run fixtures/demo-suite.yaml --out .swarmbench/fixture-run
```

### PowerShell (Windows)

```powershell
# PowerShell (from repo root)
Copy-Item -Recurse fixtures/base-repo fixtures/repo
git -C fixtures/repo init -b main
git -C fixtures/repo config core.autocrlf false
git -C fixtures/repo config user.email "fixture@example.invalid"
git -C fixtures/repo config user.name "Fixture Bot"
git -C fixtures/repo add .
git -C fixtures/repo commit -m "chore: fixture base commit"
$sha = (git -C fixtures/repo rev-parse HEAD).Trim()
Write-Output "Replace baseCommit in fixtures/tasks/*.yaml with: $sha"
```

Then run:

```powershell
node packages/cli/dist/index.js run fixtures/demo-suite.yaml --out .swarmbench/fixture-run
```

> **Windows note:** Set `git -C fixtures/repo config core.autocrlf false` (as shown above) so fixture patches apply cleanly without CRLF mismatches. If `git` is not on `PATH`, pass `--git-bin <path-to-git.exe>` or set the `SWARMBENCH_GIT_BIN` environment variable.

Integration tests typically copy `fixtures/base-repo`, `fixtures/patches`, `fixtures/steps.json`, `fixtures/tasks/*.yaml`, and `fixtures/demo-suite.yaml` into a temporary directory, initialize `repo/`, substitute the real `HEAD` commit SHA, and execute `executeSuite` or the CLI binary.
