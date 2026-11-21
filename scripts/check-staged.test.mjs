import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { forbiddenCategory, inspectStaged } from "./check-staged.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const checker = fileURLToPath(new URL("./check-staged.mjs", import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "mochi-staged-test-"));
  t.after(async () => {
    // Only remove the unique fixture directory created by this test.
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.startsWith(join(tmpdir(), "mochi-staged-test-")));
    // Windows 上 Git 退出后的目录清理曾出现 EPERM；只对自有夹具做有限重试。
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const cwd = join(root, "主题 repo");
  mkdirSync(cwd);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_")),
  );
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_AUTHOR_NAME: "Staged check fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Staged check fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  });
  const git = (args, options = {}) => {
    const result = spawnSync("git", args, {
      cwd,
      env,
      encoding: "utf8",
      windowsHide: true,
      ...options,
    });
    assert.equal(
      result.status,
      0,
      `fixture git ${args[0]} failed: ${result.error ?? result.stderr}`,
    );
    return result.stdout.trim();
  };
  const add = (path, content = "fixture content\n") => {
    const target = join(cwd, path);
    assert.ok(resolve(target).startsWith(`${resolve(cwd)}${sep}`));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    git(["add", "--", path]);
  };
  git(["init", "--quiet"]);
  git(["config", "core.autocrlf", "false"]);
  return { root, cwd, env, git, add };
}

await test("空索引、首次提交和有空格或中文的合法路径通过", (t) => {
  const f = fixture(t);
  assert.deepEqual(inspectStaged(f), { error: null, findings: [] });
  f.add("src/页面 空格.html");
  f.add("src/templates/component.html");
  f.add("docs/development-guide.md");
  assert.deepEqual(inspectStaged(f), { error: null, findings: [] });
  // A nested working directory must still inspect paths relative to the Git root.
  assert.deepEqual(inspectStaged({ ...f, cwd: join(f.cwd, "src") }), {
    error: null,
    findings: [],
  });
});

await test("阻止私有资料、本地配置、生成产物和嵌套依赖目录", (t) => {
  const f = fixture(t);
  const paths = [
    "docs/development/内部 记录.md",
    ".halo.local.json",
    "templates/index.html",
    "dist/theme.zip",
    "ui-plugin/dist/main.js",
    "node_modules/library/index.js",
    "src/node_modules/library/index.js",
  ];
  for (const path of paths) f.add(path);
  const result = inspectStaged(f);
  assert.equal(result.error, null);
  const compare = (left, right) => left.localeCompare(right);
  assert.deepEqual(result.findings.map(({ path }) => path).sort(compare), [...paths].sort(compare));
});

await test("只读检查实际索引，允许违规路径删除和重命名到合法路径", (t) => {
  const f = fixture(t);
  f.add("dist/old.zip");
  f.add("templates/old.html");
  f.git(["commit", "--quiet", "-m", "fixture baseline"]);
  f.git(["rm", "--", "dist/old.zip"]);
  mkdirSync(join(f.cwd, "src"));
  f.git(["mv", "--", "templates/old.html", "src/index.html"]);
  const before = f.git(["write-tree"]);
  assert.deepEqual(inspectStaged(f), { error: null, findings: [] });
  assert.equal(f.git(["write-tree"]), before);
  // Unstaged prohibited content must not make a valid commit fail.
  writeFileSync(join(f.cwd, ".halo.local.json"), "DO_NOT_PRINT_SECRET");
  assert.deepEqual(inspectStaged(f), { error: null, findings: [] });
});

await test("继承临时 GIT_INDEX_FILE 而不是误查工作区默认索引", (t) => {
  const f = fixture(t);
  f.add("src/index.html");
  f.git(["commit", "--quiet", "-m", "fixture baseline"]);
  const index = join(f.root, "临时 index");
  copyFileSync(join(f.cwd, ".git/index"), index);
  const alternateEnv = { ...f.env, GIT_INDEX_FILE: index };
  writeFileSync(join(f.cwd, ".halo.local.json"), "SECRET_FIXTURE_ONLY");
  f.git(["add", "--", ".halo.local.json"], { env: alternateEnv });
  assert.deepEqual(inspectStaged(f), { error: null, findings: [] });
  assert.equal(inspectStaged({ ...f, env: alternateEnv }).findings[0].path, ".halo.local.json");
});

await test("worktree 独立索引可检查，新增 gitlink 被拒绝", (t) => {
  const f = fixture(t);
  f.add("src/index.html");
  f.git(["commit", "--quiet", "-m", "fixture baseline"]);
  const worktree = join(f.root, "另一个 worktree");
  f.git(["worktree", "add", "--quiet", "--detach", worktree]);
  const head = f.git(["rev-parse", "HEAD"]);
  f.git(["update-index", "--add", "--cacheinfo", `160000,${head},vendor/library`], {
    cwd: worktree,
  });
  assert.deepEqual(inspectStaged(f), { error: null, findings: [] });
  assert.deepEqual(inspectStaged({ ...f, cwd: worktree }).findings, [
    { category: "未授权的 Git 子仓库引用", path: "vendor/library" },
  ]);
});

await test("CLI 失败只输出分类和路径，不输出凭据或 Git 错误正文", (t) => {
  const f = fixture(t);
  const secret = "SECRET_VALUE_MUST_NEVER_APPEAR";
  f.add(".halo.local.json", secret);
  const run = (cwd) =>
    spawnSync(process.execPath, [checker], { cwd, env: f.env, encoding: "utf8" });
  const rejected = run(f.cwd);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /本地 Halo 配置/);
  assert.ok(!`${rejected.stdout}${rejected.stderr}`.includes(secret));
  // Force an invalid Git directory instead of inheriting the enclosing project.
  const invalid = spawnSync(process.execPath, [checker], {
    cwd: f.root,
    env: { ...f.env, GIT_DIR: join(f.root, secret) },
    encoding: "utf8",
  });
  assert.equal(invalid.status, 1);
  assert.ok(!`${invalid.stdout}${invalid.stderr}`.includes(secret));
});

await test("真实 pre-commit 拦截 -a 和路径提交，失败时不执行 vp staged", (t) => {
  const f = fixture(t);
  f.add(".halo.local.json", "fixture baseline\n");
  f.add("src/index.html");
  f.git(["commit", "--quiet", "-m", "fixture baseline"]);
  const baseline = f.git(["rev-parse", "HEAD"]);
  mkdirSync(join(f.cwd, "scripts"));
  copyFileSync(checker, join(f.cwd, "scripts/check-staged.mjs"));
  writeFileSync(
    join(f.cwd, ".git/hooks/pre-commit"),
    readFileSync(join(projectRoot, ".vite-hooks/pre-commit")),
    { mode: 0o755 },
  );
  const bin = join(f.root, "fixture-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "vp"), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$STAGED_HOOK_MARKER"\n', {
    mode: 0o755,
  });
  const marker = join(f.root, "vp-calls.txt");
  const pathKey = Object.keys(f.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const hookEnv = {
    ...f.env,
    [pathKey]: `${bin}${delimiter}${f.env[pathKey] ?? ""}`,
    STAGED_HOOK_MARKER: marker,
  };
  writeFileSync(join(f.cwd, ".halo.local.json"), "SECRET_IN_TEMPORARY_INDEX");
  for (const args of [
    ["commit", "-a", "-m", "fixture rejected"],
    ["commit", "-m", "fixture rejected", "--", ".halo.local.json"],
  ]) {
    const result = spawnSync("git", args, { cwd: f.cwd, env: hookEnv, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /本地 Halo 配置/);
    assert.ok(!`${result.stdout}${result.stderr}`.includes("SECRET_IN_TEMPORARY_INDEX"));
    assert.equal(f.git(["rev-parse", "HEAD"]), baseline);
    assert.equal(existsSync(marker), false);
  }
  writeFileSync(join(f.cwd, ".halo.local.json"), "fixture baseline\n");
  writeFileSync(join(f.cwd, "src/index.html"), "allowed change\n");
  f.git(["commit", "-a", "-m", "fixture allowed"], { env: hookEnv });
  assert.equal(readFileSync(marker, "utf8"), "staged\n");
});

await test("嵌套 .git 与大小写变体均归入禁止路径", () => {
  // Git itself rejects .git entries, so this defensive path check has no valid Git fixture.
  assert.equal(forbiddenCategory("vendor/.git/config", "100644"), "嵌套 Git 元数据");
  assert.equal(forbiddenCategory("DOCS/DEVELOPMENT/notes.md", "100644"), "私有开发资料");
  assert.equal(forbiddenCategory(".HALO.LOCAL.JSON", "100644"), "本地 Halo 配置");
});
