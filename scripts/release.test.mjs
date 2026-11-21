import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { strToU8, unzipSync, zipSync } from "fflate";

import { checkPackage, checkRelease, isSemVer, readTheme } from "./release.mjs";

const themeSource = "metadata:\n  name: theme-mochi\nspec:\n  version: 0.1.0\n";
const theme = readTheme(themeSource);
const changelog =
  "# 更新日志\n\n## [Unreleased]\n\n## [0.1.0] - 2026-10-30\n\n### 新增\n\n- 核心阅读。\n";

await test("SemVer 接受预发布和构建标识，拒绝前导零及不完整版本", () => {
  for (const version of ["0.0.1", "1.0.0-rc.1", "1.0.0+build.01", "2.0.0-beta.x-y"]) {
    assert.equal(isSemVer(version), true, version);
  }
  for (const version of ["v1.0.0", "01.0.0", "1.0", "1.0.0-01", "1.0.0-", 1]) {
    assert.equal(isSemVer(version), false, String(version));
  }
  assert.throws(() => readTheme(themeSource.replace("0.1.0", "0.1")), /SemVer/);
});

await test("开发检查允许仅 Unreleased，不要求虚构已发布版本", () => {
  assert.doesNotThrow(() => checkRelease(theme, "# 更新日志\n\n## [Unreleased]\n"));
  assert.throws(() => checkRelease(theme, "# 更新日志\n"), /Unreleased/);
  assert.throws(() => checkRelease(theme, `${changelog}\n## [0.1.0]\n`), /Duplicate/);
});

await test("发行必须有匹配标签和非空版本说明，提取不包含其他版本", () => {
  const source = `${changelog}\n## [0.0.1] - 2026-01-01\n\n- 旧版本。\n`;
  assert.equal(checkRelease(theme, source, "v0.1.0"), "### 新增\n\n- 核心阅读。");
  assert.throws(() => checkRelease(theme, source, "v0.2.0"), /Release tag/);
  assert.throws(() => checkRelease(theme, "## [Unreleased]\n", "v0.1.0"), /non-empty/);
  assert.throws(
    () => checkRelease(theme, "## [Unreleased]\n\n## [0.1.0]\n### 新增\n<!-- later -->", "v0.1.0"),
    /non-empty/,
  );
});

function packageBytes(extra = {}, manifest = themeSource) {
  return zipSync({
    "theme.yaml": strToU8(manifest),
    LICENSE: strToU8("license"),
    "templates/index.html": strToU8("index"),
    "templates/layout.html": strToU8("layout"),
    "templates/assets/licenses/gkblog-MIT.txt": strToU8("MIT"),
    "ui-plugin/dist/ui-plugin.json": strToU8(
      '{"format":"esm","entry":"./main.test.js","style":"./style.test.css"}',
    ),
    "ui-plugin/dist/main.test.js": strToU8("export default {};"),
    "ui-plugin/dist/style.test.css": strToU8(".mochi-settings-section { color: blue; }"),
    ...extra,
  });
}

await test("ZIP 检查实际元数据，拒绝旧包与缺失运行入口", () => {
  assert.equal(checkPackage(packageBytes(), theme), 8);
  assert.throws(
    () => checkPackage(packageBytes({}, themeSource.replace("0.1.0", "0.0.1")), theme),
    /does not match/,
  );
  // 一次只移除一个必需项，避免缺少 LICENSE 提前失败而掩盖运行入口检查。
  for (const name of [
    "theme.yaml",
    "LICENSE",
    "templates/index.html",
    "templates/layout.html",
    "ui-plugin/dist/ui-plugin.json",
  ]) {
    const files = unzipSync(packageBytes());
    delete files[name];
    assert.throws(() => checkPackage(zipSync(files), theme), {
      message: `Missing package entry: ${name}`,
    });
  }
  const missingEntry = unzipSync(packageBytes());
  delete missingEntry["ui-plugin/dist/main.test.js"];
  assert.throws(
    () => checkPackage(zipSync(missingEntry), theme),
    /Missing Console UI provider entry/,
  );
  const missingStyle = unzipSync(packageBytes());
  delete missingStyle["ui-plugin/dist/style.test.css"];
  assert.throws(
    () => checkPackage(zipSync(missingStyle), theme),
    /Missing Console UI provider stylesheet/,
  );
  assert.throws(
    () =>
      checkPackage(
        packageBytes({
          "ui-plugin/dist/ui-plugin.json": strToU8('{"format":"esm","entry":"./main.test.js"}'),
        }),
        theme,
      ),
    /Missing Console UI provider stylesheet/,
  );
});

await test("ZIP 拒绝私有目录、连接配置、嵌套仓库和原始需求草稿", () => {
  for (const name of [
    "docs/development/EVIDENCE.md",
    ".halo.local.json",
    "templates/.git/config",
    "PROJECT_DEFINITION.md",
    "templates/PROJECT_DEFINITION.md",
    "src/index.html",
    "templates/../secret.txt",
    "templates\\secret.txt",
  ]) {
    assert.throws(
      () => checkPackage(packageBytes({ [name]: strToU8("private") }), theme),
      /package entry/,
      name,
    );
  }
});

await test("CLI 在 release 环境强制严格检查，并且说明输出可直接用于 Release", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "mochi-release-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "theme.yaml"), themeSource);
  await writeFile(join(directory, "CHANGELOG.md"), changelog);
  await writeFile(join(directory, "theme-mochi-0.1.0.zip"), packageBytes());
  const run = promisify(execFile);
  const script = fileURLToPath(new URL("release.mjs", import.meta.url));
  const env = { ...process.env, GITHUB_EVENT_NAME: "release", GITHUB_REF_NAME: "v0.1.0" };
  const options = { cwd: directory, env };
  assert.match(
    (await run(process.execPath, [script, "check"], options)).stdout,
    /release metadata/,
  );
  assert.equal(
    (await run(process.execPath, [script, "notes"], options)).stdout,
    "### 新增\n\n- 核心阅读。\n",
  );
  await run(process.execPath, [script, "package", "--zip", "theme-mochi-0.1.0.zip"], options);
  await assert.rejects(
    run(process.execPath, [script, "check"], {
      ...options,
      env: { ...env, GITHUB_REF_NAME: "v0.2.0" },
    }),
    /Release tag/,
  );
  await assert.rejects(
    run(process.execPath, [script, "check"], { ...options, env: { ...env, GITHUB_REF_NAME: "" } }),
    /tag is required/,
  );
  await assert.rejects(
    run(process.execPath, [script, "notes"], {
      ...options,
      env: { ...env, GITHUB_EVENT_NAME: "pull_request" },
    }),
    /tag is required/,
  );
  await assert.rejects(
    run(process.execPath, [script, "package", "--zip", "wrong.zip"], options),
    /ZIP filename/,
  );
});
