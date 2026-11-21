import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Inspect paths and modes only. Preserve GIT_INDEX_FILE: Git may supply a
// temporary index to pre-commit for `git commit -a` or a path-limited commit.
export function inspectStaged({ cwd = process.cwd(), env = process.env } = {}) {
  const result = spawnSync(
    "git",
    [
      "diff",
      "--cached",
      "--raw",
      "--no-abbrev",
      "--no-renames",
      "--no-ext-diff",
      "--no-relative",
      "-z",
      "--diff-filter=ACMRTUXB",
    ],
    { cwd, env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, windowsHide: true },
  );
  if (result.error || result.status !== 0) {
    // Git diagnostics can contain config values or source content. Do not relay them.
    return { error: "无法读取 Git 暂存索引；请确认仓库与 Git 环境。", findings: [] };
  }

  const records = result.stdout.split("\0");
  const findings = [];
  for (let index = 0; index < records.length - 1; index += 2) {
    const header = records[index];
    const path = records[index + 1];
    const match = /^:[0-7]{6} ([0-7]{6}) [0-9a-f]+ [0-9a-f]+ [A-Z]\d*$/.exec(header);
    if (!match || path === undefined || path === "") {
      return { error: "无法识别 Git 暂存路径记录；检查已停止。", findings: [] };
    }
    const category = forbiddenCategory(path, match[1]);
    if (category) findings.push({ category, path });
  }
  return { error: null, findings };
}

export function forbiddenCategory(path, mode) {
  const segments = path.toLowerCase().split("/");
  if (segments.includes(".git")) return "嵌套 Git 元数据";
  if (segments[0] === "docs" && segments[1] === "development") return "私有开发资料";
  if (segments.includes(".halo.local.json")) return "本地 Halo 配置";
  if (segments.includes("node_modules")) return "依赖安装目录";
  if (["templates", "dist"].includes(segments[0])) return "生成产物";
  if (segments[0] === "ui-plugin" && segments[1] === "dist") return "生成产物";
  if (mode === "160000") return "未授权的 Git 子仓库引用";
  return null;
}

export function main(options) {
  const { error, findings } = inspectStaged(options);
  if (error) {
    console.error(`暂存检查失败：${error}`);
    return 1;
  }
  if (findings.length > 0) {
    console.error("暂存检查未通过；以下路径不应进入主题主仓库：");
    for (const { category, path } of findings) {
      console.error(`- ${category}：${JSON.stringify(path)}`);
    }
    console.error("请只移除索引中的违规新增或修改，保留本地工作；删除违规文件的提交允许通过。");
    return 1;
  }
  console.log("暂存路径检查通过。");
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
