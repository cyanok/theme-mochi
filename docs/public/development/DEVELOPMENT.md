# 开发指南

本指南面向修改、构建和维护 Mochi 的贡献者。安装已有主题包不需要 Node.js 或 pnpm，站点配置见[用户指南](../USER_GUIDE.md)。

开发以当前源码、[项目规格](../PROJECT_SPEC.md)、[设计规范](../design/DESIGN_SPEC.md)、[页面规格](../design/PAGE_SPEC.md)和[集成契约](INTEGRATION_CONTRACTS.md)为依据。提交与 PR 约定见[文档维护](#文档维护)。

## 开发环境

- Halo `>=2.27.2`。
- Node.js `^24.21.0`，推荐使用 [.node-version](../../../.node-version) 指定的版本
- pnpm `12.4.2`，以 [package.json](../../../package.json) 的 `packageManager` 为准

### 接入 Halo

1. 准备可访问的 [Halo 开发实例](https://docs.halo.run/developer-guide/theme/prepare)，克隆本仓库。
   新建分支预览容器时，显式开启 Halo 的服务端模板缓存。在 Compose 的 Halo 服务 `environment` 中设置 `SPRING_THYMELEAF_CACHE: "true"`，或在 `docker run` 命令中传入 `-e SPRING_THYMELEAF_CACHE=true`。
2. 核对 [theme.yaml](../../../theme.yaml) 的 `metadata.name`，将项目放入 Halo 工作目录的 `themes/<主题 ID>/`；Docker 使用对应目录挂载。若直接挂载 Git 工作区，控制台卸载主题也可能删除宿主机上的源码和未提交文件。测试卸载应使用独立副本。
3. 在项目根目录安装依赖并启动监听构建：

   ```bash
   pnpm install --frozen-lockfile
   pnpm dev
   ```

4. 首次构建完成后，在 Halo 控制台「主题」→「主题管理」→「本地未安装」中安装并启用主题，访问 Halo 站点预览。

`pnpm dev` 串行重建 `templates/` 和 `ui-plugin/dist/`，不启动预览服务器。监听构建失败时，修正文件并保存即可重试。

登录 Halo 控制台后，在同一开发站点打开 `/console/theme?theme=theme-mochi` 可直达 Mochi 的「详情」页。找到显示 Mochi 名称和版本的卡片，点击**卡片右上角的「⋯」**，即可看到「重载主题配置」和「清理模板缓存」。

当开发实例已挂载当前工作区并启用 Mochi，`pnpm build` 或监听构建成功后，按改动选择操作。

- 修改**前台样式、脚本或模板**后，刷新受影响的前台页面。确认返回的 HTML 或实际加载的 CSS／JS 对应本次产物，即可验证改动。
- 修改 **Console UI 扩展**后，完整刷新控制台页面以加载新扩展。
- 修改 **`theme.yaml` 或 `settings.yaml`** 后，在上述菜单选择「重载主题配置」。
- 如果刷新前台后服务端**仍返回旧模板**，先核对挂载目录、启用主题和构建产物。确认三者正确且服务端模板缓存已开启时，在上述菜单选择「清理模板缓存」，再刷新同一页面核对。

仅在需要连续修改模板时，将分支预览容器的 `SPRING_THYMELEAF_CACHE` 临时设为 `false`，编辑结束后恢复为 `true`。通过 Compose 更改环境变量后，运行 `docker compose up -d <服务名>` 让新配置生效。验证固定产物的加载体验时保持模板缓存开启，分别记录首次请求、预热后的重复请求及浏览器缓存条件。详见[加载与滚动恢复检查](../testing/HALO_SMOKE_TEST.md#加载与滚动恢复)及 [Halo 性能实践](https://docs.halo.run/developer-guide/theme/performance)。

## 检查命令

| 变更                       | 检查                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 仅文档                     | `pnpm check`，核对链接、描述与实际实现                                                                      |
| 源码、资源或元数据         | `pnpm build`；影响页面行为时执行[运行时冒烟检查](../testing/HALO_SMOKE_TEST.md)                             |
| 阅读交互                   | 另运行 `pnpm test:reading`，覆盖明暗、权限判据、日期、历史状态、焦点、缩放及目录定位等回归                  |
| 主页统计与认证             | 另运行 `pnpm test:showcase`，覆盖分页、日期、可见性、分类、取消／失败重试和导航认证弹窗的表单切换与原文回跳 |
| 插件列表与留言交互         | 另运行 `pnpm test:plugins`，覆盖分页、公开过滤、去重、回复计数、富文本清洗与图片预览                        |
| 构建脚本、配置、依赖或补丁 | 另运行 `pnpm test:build`，覆盖图标内联、模板处理、产物及监听构建                                            |
| 发行检查或 CI/CD 接线      | 另运行 `pnpm test:release`                                                                                  |
| 暂存检查或 hook 接线       | 另运行 `pnpm test:staged`                                                                                   |

`pnpm fix` 可修复格式和可自动处理的问题。静态检查不能替代真实页面验收。安装依赖时 `prepare` 配置提交 hook，先执行 `pnpm check:staged` 检查私有路径、生成产物及嵌套仓库，再运行 `vp staged`；路径检查不包含密钥内容扫描。依赖补丁的用途与升级要求见[补丁说明](../../../patches/README.md)。

监听范围为 `src/`、`public/`、`ui-plugin/`（排除其 `dist/` 产物），以及根目录的 `theme.yaml`、`vite.config.ts`、`tsconfig.json` 和 `.env*`。修改范围外的配置依赖或安装、更新依赖后，重启 `pnpm dev`。

环境文件放在项目根目录。`pnpm dev` 和 `pnpm build` 默认使用 Vite 生产构建模式，读取 `.env`、`.env.local`、`.env.production` 和 `.env.production.local`。`import.meta.env.VITE_*` 会写入浏览器产物，只用于公开配置；Git 忽略不阻止这些值进入构建。

## 项目目录

```text
src/                    # HTML、CSS 与 TypeScript 源码
  assets/css/           # main.css 统一入口；基础、布局、组件、正文、页面及 Halo 适配
  assets/js/            # main.ts 初始化与事件协调；各交互模块
  partials/             # 构建期复用，不单独输出
  modules/              # Halo 运行时片段，随产物输出
  layout.html           # 插件公共布局 html(head, content)
public/                 # 原样复制的静态资源与第三方许可
ui-plugin/src/          # Halo Console 主题 UI 扩展源码
ui-plugin/dist/         # UI 扩展产物，禁止直接编辑或提交
i18n/                   # 固定界面文案
scripts/                # 开发、测试与产物校验
docs/public/            # 用户指南、开发指南、现行规格与冒烟清单
patches/                # pnpm 依赖补丁
templates/              # 构建产物，禁止直接编辑或提交
dist/                   # 主题 ZIP 产物，禁止提交
```

### 页面布局与资源

`src/` 下除任意层级 `partials/` 外的 HTML 都是构建入口，按相对路径输出。`src/partials/layout.html` 在构建期展开 `<include>` / `<slot>`；`src/layout.html` 是供插件消费的 Halo 运行时布局，两者共享外壳并保留 Halo 页脚注入。

新增主题页可参考 [index.html](../../../src/index.html)：

```html
<include src="layout.html">
  <template name="head">
    <title th:text="${site.title}">Site Title</title>
  </template>
  <h1 th:text="${site.title}">Site Title</h1>
</include>
```

此处 `layout.html` 从 `src/partials/` 查找。文件名和访问方式遵循 [Halo 模板路由](https://docs.halo.run/developer-guide/theme/template-route-mapping)；添加 HTML 不会注册新路由，自定义模板须在 `theme.yaml.spec.customTemplates` 声明。

模板中的 `head` 插槽采用上述展开写法，起止标签与内部元素分别换行。过长的 `th:with` 按变量绑定分行，保持绑定顺序和表达式内容；函数参数、字符串及行内文字边界不为排版随意拆分。当前格式器会保留这些显式换行，但不会主动将所有紧凑写法展开；编辑后运行 `pnpm exec vp fmt <文件路径>`，再用 `pnpm check` 确认，避免依赖一次性手工排版或全局放宽 HTML 空白规则。

共享布局的资源入口使用相对于 `src/` 的根路径，如 `/assets/js/main.ts`。无需编译的文件放在 `public/assets/`，构建后位于 `templates/assets/`。固定文案使用 `#{...}`，同步维护 `i18n/default.properties` 与 `i18n/zh_CN.properties`。

CSS 的响应式、明暗和局部状态随所属组件维护，全局减少动效规则最后导入；拆分文件不提供选择器作用域。TypeScript 通过显式初始化接线，`main.ts` 统一协调滚动，`partials/head.html` 保留首屏明暗与恢复占位。博客专用的 `partials/count-up.html` 在解析阶段准备数字装饰层，沿用页面入场判定并独立响应减少动效，避免延迟模块把已显示的终值重置为0。移动抽屉迁移同一份阅读节点，不复制模板；滚动坐标由浏览器管理。行为约束见[设计规范](../design/DESIGN_SPEC.md)。

字体使用本地 Fontsource Latin 变量字体，中文回退系统字体；固定 MingCute 图标在构建时内联。资源与许可保留在 `public/assets/`，不依赖客户端字体或图标 CDN；完整来源见[第三方资源与许可](#第三方资源与许可)。

## 打包与发布

从源码制作安装包时，检出要安装的分支或提交，使用[开发环境](#开发环境)指定的 Node.js 和 pnpm，在仓库根目录执行以下命令。打包可在没有 Halo 实例的机器上完成。

```bash
pnpm install --frozen-lockfile
pnpm build
```

`pnpm build` 执行静态与开发版本检查、TypeScript 检查、主题和 Console UI 扩展构建、模板验证、打包及 ZIP 校验，生成 `dist/<主题 ID>-<版本>.zip`。ID 和版本取自 `theme.yaml`；可在 Halo 控制台上传 ZIP 安装。只构建不打包时运行 `pnpm build-only`；`pnpm build:console` 可单独构建 UI 扩展，`pnpm verify:build` 仅检查已有模板产物。ZIP 校验同时确认 UI 扩展清单及其脚本、样式存在。

使用默认打包范围，不使用 `theme-package --all`。ZIP 含根 README，完整指南及文档截图保存在源码仓库。向没有仓库访问权限的安装者分发时，将同一提交的[用户指南](../USER_GUIDE.md)与其 `images/` 配图一并提供，或给出该读者可打开的同版文档地址。正式发行前从访客身份核对下载与说明入口，按冒烟清单完成适用运行验收，复核 ZIP 条目、敏感内容和许可。

- [CI](../../../.github/workflows/ci.yaml)：构建流程、发行校验、阅读、主页／认证及插件交互回归、暂存边界与 hook 测试，以及完整构建打包。
- [Release](../../../.github/workflows/cd.yaml)：GitHub Release 发布时触发，验证标签、日志和构建流程后调用 Halo 共享工作流。默认跳过应用市场，发布权限与生产操作遵循项目规则。

### 首次上架 Halo 应用市场

1. 从发行提交构建拟上传的主题 ZIP，按[冒烟清单](../testing/HALO_SMOKE_TEST.md)和 [Halo 主题发布验收清单](https://docs.halo.run/developer-guide/theme/release-checklist)，在最低兼容版本和计划支持的当前 Halo 版本上验证该 ZIP 的安装、配置、使用和卸载。有上一正式版本时，一并验证升级。
2. 以获批的 Halo 应用市场开发者账号创建免费主题草稿，填写简介、详情、Logo、真实界面截图和访客可用的外链。核对 `theme.yaml` 的 `homepage`、`issues`、`license` 及版本和兼容范围。创建唯一一个初始草稿版本，填写版本说明并上传主题 ZIP。[Halo 发布应用](https://docs.halo.run/developer-guide/app-store/publish-app)
3. 补充 gkBlog 的派生来源、上游沟通记录、可验证的功能差异和维护计划，确认上架协议后提交首次审核。应用在审核通过后发布。GitHub Release 可独立分发，应用市场的自动同步可在首次审核通过后接入。[应用市场审核指南](https://docs.halo.run/developer-guide/app-store/app-review-guidelines) · [Halo 发布应用](https://docs.halo.run/developer-guide/app-store/publish-app)

### 版本管理

`theme.yaml.spec.version` 是唯一人工维护的发行版本，`package.json` 不保存第二份主题版本。

- 修复升 PATCH，兼容功能升 MINOR；0.x 的设置键、注解、模板或支持基线发生破坏性变化时升 MINOR，并说明迁移方式。
- 完成发行验收并确认公共契约稳定后进入 1.0，此后破坏兼容升 MAJOR。里程碑不表示自动发行。
- 日常变化记入 `CHANGELOG.md` 的 `[Unreleased]`，不为开发提交虚构发行历史。
- 准备已授权发行时，更新 `theme.yaml`，将本次变化整理到 `## [版本] - YYYY-MM-DD`，保留顶部 Unreleased；标签固定为 `v<版本>`。

```bash
# 开发检查，允许仅有 Unreleased
pnpm check:release

# 已授权发行时，将示例版本替换为实际版本
pnpm check:release --tag v0.1.0
pnpm build
pnpm verify:package --tag v0.1.0
pnpm release:notes --tag v0.1.0
```

发行检查要求标签、版本、非空日志和 ZIP 一致。Release 正文使用 `release:notes` 输出，安装包使用刚校验的 ZIP。脚本不会提交、打标签、推送或创建 Release；`release: published` 校验失败会阻止后续上传，但不会撤回已创建的 Release。

## 验证范围

以下是截至 2026-11-18 已有运行记录的覆盖摘要，不是每次文档修改重新执行的结果。具体变更仍按[冒烟清单](../testing/HALO_SMOKE_TEST.md)选择场景，并绑定实际源码、环境与条件。

| 范围         | 已有证据与边界                                                                                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Halo 与安装  | 在独立 PostgreSQL／数据目录完成 2.27.2 → 2.27.3 升级，验证 2.27.3 的 ZIP 安装、启用、更新和重载配置；原本地实例随后升级到 2.27.3。主题、插件、内容及已保存配置在记录范围内保留，不推导所有版本或部署方式均通过    |
| 浏览器与设备 | IAB Chromium 已测键盘、减少动效、短屏与缓存。Windows Chromium／WebKit 在 430px 视口复验菜单、焦点、触摸下拉与分页。维护者确认局域网回测通过，未分项记录内核和系统键盘结果。Firefox 未测                           |
| 模板与布局   | 2.27.2／2.27.3 均用 Moments 1.19.0 原生详情页验证共享布局，临时取消主题同名覆盖后恢复。品牌更新在 2.27.3 的真实博客侧栏验证了展示作者无头像且简介为空。多作者和全站分类／标签为空仍缺少真实站点验收               |
| 错误与认证   | Halo 2.27.3 在登录工坊停用时，以 Chromium 和窄屏 WebKit 验证导航密码登录后返回原文、原生整页入口及找回密码导航。邮箱验证码、TOTP 与 OAuth 未做端到端验证。真实 404 与退出有历史记录，500 等状态只隔离执行模板分支 |
| 插件与内容   | 列表、图片预览、留言公开过滤及部分交互有运行或受控响应证据；完整身份／评论可见性矩阵、真实上传、Lottie、动态片段关联、音视频、投稿与拒绝路径仍有未覆盖项，不能用静态契约核对代替                                  |

运行观察还包括插件异步挂载、内容变化引起的滚动位移，以及部分插件组合和对比度限制。影响使用的条件集中在[用户指南](../USER_GUIDE.md#支持范围与已知限制)，技术原因在[集成契约](INTEGRATION_CONTRACTS.md#搜索评论与正文增强)。局部通过不代表完整兼容或发行验收完成。

## 第三方资源与许可

Mochi 源码采用 [GPL-3.0](../../../LICENSE)。第三方代码、字体、图标与历史复用资源保留自己的许可；整理产品文档不会改变来源归属或删除随包声明。

| 代码或资源                         | 随包声明                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOMPurify                          | [Apache-2.0](../../../public/assets/licenses/dompurify-Apache-2.0.txt)                                                                                           |
| Highlight.js                       | [BSD-3-Clause](../../../public/assets/licenses/highlightjs-BSD-3-Clause.txt)                                                                                     |
| PhotoSwipe                         | [MIT](../../../public/assets/licenses/photoswipe.txt)                                                                                                            |
| node-qrcode / dijkstrajs           | [node-qrcode MIT](../../../public/assets/licenses/qrcode.txt)、[dijkstrajs MIT](../../../public/assets/licenses/dijkstrajs.txt)                                  |
| MingCute                           | [Apache-2.0](../../../public/assets/licenses/mingcute-Apache-2.0.txt)                                                                                            |
| Plus Jakarta Sans / JetBrains Mono | [Plus Jakarta Sans OFL](../../../public/assets/licenses/plus-jakarta-sans-OFL.txt)、[JetBrains Mono OFL](../../../public/assets/licenses/jetbrains-mono-OFL.txt) |
| gkBlog 历史来源声明                | [MIT](../../../public/assets/licenses/gkblog-MIT.txt)                                                                                                            |

许可文件位于 `public/assets/licenses/`，随构建产物分发。新增、升级或替换资源时核对实际分发内容及对应声明；历史来源不承担当前产品设计或验收依据。

## 文档维护

调整功能时，先从[用户指南](../USER_GUIDE.md)核对使用步骤，从[集成契约](INTEGRATION_CONTRACTS.md)核对字段与启用条件。共享交互和单页结构分别归[设计规范](../design/DESIGN_SPEC.md)与[页面规格](../design/PAGE_SPEC.md)。用旧按钮名、页面名或已移除的功能名回查 README、规格、冒烟清单与 Unreleased 中仍在描述当前行为的句子。改标题或路径时也核对入口链接。

提交以一个可以独立说明、验证的改动为单位。作者在 PR 范围改变时按完整差异更新标题与正文，说明最终行为或维护收益。Reviewer 从其中一条行为出发，沿[检查命令](#检查命令)和[冒烟清单](../testing/HALO_SMOKE_TEST.md)核对证据。正文写明实际环境、操作结果和剩余限制；同一 PR 包含先前验收时，标出对应源码和本次复用的范围。

例如，修改 ZIP 升级说明，应更新[安装与更新](../USER_GUIDE.md#安装与更新)，从 README 确认入口仍可达。只改说明时执行文档检查，引用以往的升级结果时注明来源。若也改了安装行为，按[安装、更新与配置保留](../testing/HALO_SMOKE_TEST.md#安装更新与配置保留)验证，在 PR 中写清两端包的来源、实际保存值与恢复结果。同名开发包可能对应不同提交，引用校验值时从实际交付文件读取。

纯文档变更执行 `pnpm check`，另核对本地链接、标题锚点、HTML 图片与链接引用、示例命令及描述与实现的一致性。页面截图应来自真实 Mochi 页面并记录采集日期、源码与视口；示例站点数据不作为安装默认值。公开开发不依赖私有记录，历史验证不改写为本次复验。
