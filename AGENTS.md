# Mochi 项目协作约定

默认使用简体中文。文本格式遵循 `.editorconfig` 和 `.gitattributes`。

## 开发与验证

- Halo 兼容范围和主题版本以 `theme.yaml` 为准。Node.js 版本以 `.node-version` 为准，pnpm 版本以 `package.json` 的 `packageManager` 为准。
- 主题源码在 `src/`，无需编译的资源在 `public/`，Console UI 扩展源码在 `ui-plugin/src/`。`templates/`、`dist/` 和 `ui-plugin/dist/` 是构建产物，不直接编辑或提交。
- 保留 Halo 原生永久链接、认证、表单和插件公开契约。`src/layout.html` 对外提供 `html(head, content)`。修改共享布局时，验证普通主题页和使用该布局的插件页。
- 仅改文档运行 `pnpm check`。修改源码、资源或元数据运行 `pnpm build`。构建、发行、提交 hook 及功能回归的专项检查按[开发指南](docs/public/development/DEVELOPMENT.md#检查命令)选择。
- 修改模板、样式、交互或插件集成后，确认开发实例已加载当前产物，再按[冒烟清单](docs/public/testing/HALO_SMOKE_TEST.md)验证受影响的场景。必要场景因环境受阻时，在 PR 中写明缺少的条件及尚未确认的行为。
- 使用方式、默认行为或兼容范围变化时，更新对应的现有文档。用户可感知的未发布变化记入 `CHANGELOG.md` 的 `Unreleased`。当次验证结果写在 PR，今后需要重复验证的场景加入测试或冒烟清单。
- 本地连接配置、凭据、私有资料和临时验证文件不得进入提交或发行包。使用默认打包范围，按[打包与发布](docs/public/development/DEVELOPMENT.md#打包与发布)校验实际 ZIP。

## Commit 与 PR

- 咨询和探索默认留在本地。小改动完成并通过适用的本地检查后，通常提交一次。较大改动可按能独立说明和验证的部分拆分提交。
- 一个可独立验收的改动使用一个 PR，相关代码、测试和文档一起交付。准备公开审阅时推送并开 PR。需要提前协作或运行远端 CI 时可开 Draft，写明待完成事项。
- Commit 和 PR 标题使用 `<type>: <简体中文摘要>`，说明解决的问题、行为变化或维护收益。PR 正文写必要背景、实际验证和影响合并判断的限制。
- 审查修正追加到原分支，继续使用同一个 PR。范围、最终行为或验证结论变化时，更新对应的标题或正文。合并前无需手动压缩分支提交。
- 所有进入 `main` 的变更通过 PR，由维护者决定是否合并。统一采用 Squash and merge，合入提交沿用 PR 标题，保留 GitHub 附加的 PR 编号。下一个独立任务从更新后的 `main` 新建分支。

## 授权边界

- 维护者明确启动开发任务后，允许为该任务在 `cyanok/theme-mochi` 提交，向已核实指向该仓库的 `origin` 推送 `features/<英文任务名>` 分支，并创建或更新目标为 `main` 的 PR。当次提出的只读、仅本地或不提交要求优先。
- 合并、启用自动合并、删除分支、改写已推送历史、打标签、发布 Release、操作 Halo 应用市场，以及变更仓库设置或运行环境，均须另行明确授权。
- 改变认证或权限边界、破坏已有兼容性、迁移数据或操作生产环境前，须就具体变更取得维护者授权。
