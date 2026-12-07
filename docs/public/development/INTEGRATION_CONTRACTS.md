# 集成契约

## 状态与职责

本文件集中维护 Mochi 当前实现的接口、设置默认值、覆盖顺序和插件条件。安装配置见[用户指南](../USER_GUIDE.md)，功能范围见[项目规格](../PROJECT_SPEC.md)，视觉与页面行为分别见[设计规范](../design/DESIGN_SPEC.md)、[页面规格](../design/PAGE_SPEC.md)。

Halo 核心接口以 `v2.27.2` 为已核对版本，目标版本源码优先于未版本化文档；主要运行验证使用 2.27.3，不将最低支持版本、契约核对版本和实际验收版本混为一谈。运行覆盖见[验证范围](DEVELOPMENT.md#验证范围)。

## 模板、路由和资源

- 主题源码位于 `src/`，编译资源位于 `src/assets/`，原样资源位于 `public/`；Console 主题 UI 扩展源码位于 `ui-plugin/src/`。不编辑或提交生成的 `templates/`、`dist/`、`ui-plugin/dist/`。
- `src/partials/` 及任意嵌套 partials 只供构建期复用；需要运行时输出的片段放 `src/modules/`。
- `src/partials/layout.html` 是 Vite 构建布局；`src/layout.html` 输出插件使用的 `html(head, content)`，保留动态 head、content 与 Halo 页脚注入。二者不能互相替代。
- 博客、分类、标签、作者与归档列表的文章链接，以及公开文章的相邻文章、标题上方分类和文末标签链接接入 Swup。这些文章列表内的页码、前后页及快翻链接使用 Halo 渲染的原始 href 进行局部导航。年份和月份标题也通过实际 href 加入归档阅读路径。文章列表的跳页表单按同一列表的模型 URL 导航。文章卡片的作者与分类、文章署名、博客侧栏和分类标签面包屑也使用实际永久链接。切页前清理页面监听和计时器，挂载后从当前 DOM 读取实际条目与评论入口。
- 已接入的页面中，主导航默认局部切换同站、当前窗口的博客首页、归档、分类、标签总览及支持版本的图库。按 Halo 的 `site.routes.archivesUri`、`categoriesUri`、`tagsUri` 与实际菜单 href 精确匹配。Logo 指向博客根路径或配置为使用个人主页模板的公开页面时接入，同地址的主菜单项也适用。总览中的分类卡片和标签使用模型永久链接。独立插件布局、新窗口和外链使用原生入口。等待新页面样式时保留当前内容，主动导航从目标页顶部开始，历史返回恢复位置与入口焦点。Swup 每次读取当前页面响应。
- 控制中心的归档、公开文章动态、最近阅读、收藏和继续阅读，以及快捷菜单的随机文章，可从阅读页进入同一会话。续读使用现有 `#mochi-resume` 恢复段落。个人主页可从最近写作和日历进入公开文章，返回时重新挂载主页组件。整页返回或刷新个人主页时由浏览器恢复视口，阅读模块就绪后保留当前滚动位置。评论、瞬间动态、认证与插件表单继续使用原入口。
- 直达已接入的公开文章、普通单页、关于页、个人主页或留言页时，主题在 Halo 注入的标准 tracker 执行前设置 `data-auto-track="false"`，由它的 `trackView()` 完成首次计数，再启动阅读导航。后续实际显示这些页面时，按该次导航的目标 URL、统计标签的 `posts` 或 `singlepages` 及资源名调用 counter 接口，遵循访客统计禁用设置。初始 tracker 已自动运行、采用自定义配置或被省略时，直达入口使用原生导航。目标文档含 LightGallery 页头初始化脚本、有效 Text Diagram 图表、其他正文脚本或未适配的评论初始化脚本时，由浏览器整页加载。
- 接入 Halo 官方 Comment Widget 3.5.1 的文章、普通单页和关于页使用 `<halo:comment>` 输出的容器和模块预加载地址。局部访问先准备模块，正文替换后才用当前 `Post` 或 `SinglePage` 的类型与资源名调用一次 `init`。直接打开或刷新时由插件原生初始化。官方组件在评论区进入视口时挂载。文章、单页与瞬间的局部切页和历史遍历沿用插件按评论主体保存的正文草稿。主题不模拟 `beforeunload`，整页离开由插件和浏览器处理。进入这些评论页时若本地存储不可写，则使用原生文档导航。缺少 Navigation API 历史条目标识时，使用官方组件的文章和单页仍整页打开。触屏通过官方 `--halo-cw-base-font-size` 变量使 0.875em 的输入区达到 16px。Comment Next 继续自动挂载。
- 普通页面使用 Halo 已注册路由；新增 HTML 本身不注册路由。文章、分类、标签、作者和分页链接优先取模型 permalink、nextUrl、prevUrl，不硬编码用户可修改的路径。首页、归档、分类、标签和作者共用 `modules/collection :: pagination(result)`；前后页使用模型 URL，数字页从当前模型 `nextUrl` 去掉末尾 `/page/{number}` 后生成，保留可配置集合路径及归档年月，首页空前缀的第一页回到 `/`。
- `page_about.html`、`page_home.html` 与 `page_message.html` 已声明在 `theme.yaml.spec.customTemplates.page`，由已发布 SinglePage 选用；普通页与自定义页均读取当前 `singlePage`。`header.home_page` 只改变共享导航 Logo／标题链接，不接管根路径。
- Halo 错误入口为 `error/error.html`，仅使用 `error.status` 区分固定安全文案；不输出 `error.title/detail/instance` 等内部信息。独立外壳保留 Halo 资源与页脚注入，不使用普通 Header/Footer。
- 身份优先取 `site.title/logo/favicon/subtitle`；未配置 Logo 时使用 `mochi-mark.webp`，导航底托由 CSS 读取主题配色；自定义 Logo 直接显示原图。未配置 favicon 时输出 `favicon.png`，自定义 favicon 沿用 Halo 注入，不重复输出。SEO 描述、关键词和注入由 Halo 负责，不重复输出。
- 固定界面文案通过 Halo i18n 表达式提供，添加时同步 default.properties 与 zh_CN.properties。

依据：[模板路由](https://docs.halo.run/developer-guide/theme/template-route-mapping)、[页面布局](https://docs.halo.run/developer-guide/theme/page-layout)、[全局变量](https://docs.halo.run/developer-guide/theme/global-variables)。

### 按访客路线扩展局部切页

| 访客路线                                                               | 当前方式与验收重点                                                                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 个人主页、博客首页 → 最近写作、日历或博客文章 → 相邻文章 → 返回        | 已验证的入口默认局部切页。核对整段只加载一次文档，前进后退回到原条目或日历时段，文章和个人主页分别统计实际展示。                                 |
| 个人主页的关于按钮、站内作品或关联单页的主菜单 → 普通页或关于页 → 返回 | 使用公开单页的实际永久链接，按 `singlepages` 统计。窄屏恢复作品栏横向位置、原卡片在视口中的高度与链接焦点，点击装饰封面后焦点回到同卡标题。      |
| 文章或主导航 → 归档、分类、标签、作者 → 列表分页或文章 → 逐级返回      | 已验证的入口默认局部切页。按 Halo 的永久链接和分页语义导航，逐级恢复滚动与实际入口焦点。                                                         |
| 控制中心 → 最近阅读、收藏或续读 → 返回                                 | 从已接入的阅读页进入同一会话。按已有阅读位置恢复正文，返回后可继续使用控制中心。                                                                 |
| 个人主页或阅读页 → 图库分组、翻页与灯箱 → 返回                         | Photos ≥2.1.2 的主题图库加入同一会话。图库内分组、翻页和追加由图册管理，跨页往返由 Swup 管理。验收覆盖原图、关闭回焦、分组深链接及返回原始视口。 |
| 个人主页或阅读页 → 瞬间锚点、评论或图片 → 返回                         | Moments ≥1.19.0 的主题列表通过 Swup 局部往返。主页锚点定位目标条目，返回恢复入口焦点及视口。分页只替换时间线和页码。                             |
| 已接入页面 → 顶栏或页脚的友链 → 申请或访问站点 → 返回                  | Links ≥2.5.0 的主题友链加入同一会话。验收覆盖返回原入口、弹窗卸载和验证码与提交反馈。                                                            |
| 主页或阅读页 → 留言墙、原生评论或回复 → 返回                           | Comment Next ≥1.3.0 时，公开留言页可加入同一会话。验收覆盖便签慢响应、评论组件重访及来源视口。                                                   |
| 认证、插件表单、外链、独立插件布局及有专用启动脚本的文章               | 使用原生导航，由对应页面管理身份、脚本、表单和资源。                                                                                             |

扩展按可完成的往返路线验收，同时覆盖直接进入、连续前进后退和慢响应。以实际文档加载次数、首个可滚动帧、滚动与焦点恢复和业务结果判断收益。同文档跨页历史切换时，主题使用 Navigation API 的手动滚动选项，避免等待请求时浏览器先把旧页滚到目标位置。浏览器已启动原生历史过渡时，主题在 `navigate` 期间保存离开页位置，并保留原生滚动恢复，避免把旧内容被移动后的位置写入该历史条目。两种历史切换均由 Swup 替换内容并恢复浏览位置和焦点。原生跨文档返回、同页锚点以及图库内分组继续使用各自的恢复逻辑。历史切换的局部请求失败时，按当前历史条目原生打开目标。等候目标样式期间已后退时，取消的页面不替换正文、不移动焦点，也不产生访问计数。

主动 Swup 跨页在替换并定位后让新主内容从 72% 不透明度淡入 160ms，页标题同步上移 4px。同一读者集合的分页与归档年月筛选按集合标识只替换结果容器，归档总数在原副标题节点更新。列表分页、归档筛选和图库分组或翻页只让新结果从 88% 不透明度淡入 150ms。追加保留已有列表节点。历史前进后退、锚点、继续阅读和减少动效直接呈现。原生切页直接呈现，保留原生链接、刷新和无脚本行为。

## 主题设置与文章注解

`theme.yaml` 已声明 settingName 为 `theme-mochi-setting`、configMapName 为 `theme-mochi-configmap`。配置组只在字段实际实现时建立，不预建空组。设置键与已保存值属于配置兼容边界。

新安装使用上述名称；已有 Halo 安装重载主题时可能保留原有 configMapName。主题通过 `theme.config` 读取实际绑定配置，不自行迁移或删除既有 ConfigMap。

表单按 `basic`（全局设置）、`header`（导航）、`blog`（博客列表）、`post`（文章阅读）、`home`（个人主页）、`footer`（页脚）排列，分组与现有字段的存储键沿用原值。主页已移除插画、首屏社交及旧下方内容模块的字段；写作卡片沿用 `home.show_statistics`，近期内容和精选作品使用独立开关。

`home.show_photos` 默认开启；`home.photos_title`、`home.photos_eyebrow` 留空分别使用本地化标题与 THROUGH THE LENS，`home.photos_tag` 默认及留空为“主页精选”。仅在 `PluginPhotos >=2.1.2` 可用且开关未关闭时输出模块；浏览器按标签请求公共 `/apis/api.photo.halo.run/v1alpha1/photos?tag=...&page=1&size=5`，不遍历整库。标签精确匹配，顺序沿用插件默认拍摄时间降序，缺失时使用创建时间；第一张为主图，不另设排序字段。

成功后最多渲染五张，空结果或失败收起章节，离页取消未完成的请求。已展示的公开选集随历史条目保存。原生或 Swup 前进后退时，标签一致则先同步还原卡片，再恢复滚动。新页面及刷新照常查询，等待时按当前标签上次成功返回的数量预留拼贴位置，未知数量按五张布局。结果数量变化时，章节高度随实际内容更新。名称与描述使用 `textContent`，原图和封面仅接受 HTTP(S)。同源 Halo 上传附件按卡片尺寸请求缩略图，已带参数及外链保持配置的封面地址，查看器使用原图。[Photos v2.1.2 查询](https://github.com/halo-sigs/plugin-photos/blob/v2.1.2/src/main/java/run/halo/photos/PhotoQuery.java)

主页照片按需加载共享 image-viewer／image-thumbnails，仅使用当前精选集合，不调用图库整组发现逻辑；封面与原图不同时不复用封面尺寸。JavaScript 不可用时章节隐藏；查看器加载失败保留原图导航。配置关闭不删除标签，图片、描述、封面和相册归属始终由图库管理。

`home.show_projects` 为默认开启的精选作品开关；`home.projects` 使用 Halo `array`，不按三项截断，默认含一项可移除的 Mochi 示例，未设置有效入口时不展示，空数组不回填示例；不自动创建独立页面或写入实例资源名称。条目字段为 `name`、`description`、`kind`、`status`（空／building／active／archived）、`cover`、`logo`、`tags`（最多三个字符串）、`link_type`（external／page）、`url`、`page`、`link_label`、`source_url`。排序决定展示顺序；前台按可见宽度横向浏览，未加载脚本时网格换行，配置文本转义输出，外部入口仅接收 HTTP(S)。站内入口按 `page` 的资源名称通过公开页面列表解析原生 permalink，分页尺寸100、仅匹配必要页；无效、未发布或非公开资源不渲染卡片，避免 `getByName` 对删除资源的404中断主页。页面正文不存入主题设置，不要求额外插件；同一条目的页面仅解析一次。源码与主要入口完全相同时隐藏重复入口。

站点标题、Logo、favicon、SEO、通用注入属于 Halo 系统设置；路由、分页和内容权限沿用原生能力。文章顶部导航、链接／链接组封面继续使用注解元数据；页面模板在 SinglePage 编辑入口选择。评论、认证、图库等业务设置仍归各插件和 Halo，不新增主题权限层或页面搭建器。

以下字段定义来自 `settings.yaml` 及其模板消费者：

| 设置键                            | 类型／默认                                   | 作用与缺省行为                                                                                 |
| --------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| basic.color_scheme                | radio：system / light / dark；system         | 无访客主动选择时的默认明暗                                                                     |
| basic.sound_enabled               | switch；true                                 | 全站操作音效；false 时不加载声音资源。启用时由访客用本地偏好 `mochi.sound-muted` 静音          |
| basic.quick_actions_enabled       | switch；true                                 | 默认启用鼠标右键快捷菜单，保留已存关闭值；无额外点击入口；关闭不生成菜单／弹窗，不查询随机文章 |
| basic.social_links                | array；空                                    | label、url、icon、hover_color；仅在页脚显示，由页脚开关控制；空列表不显示，空图标回退链接图标  |
| basic.site_start_date             | date；空                                     | 供侧栏运行天数与页脚年份共用；天数按访客本地日历计算，空、非法或未来日期隐藏                   |
| header.menu_name                  | menuSelect；空                               | 空值用主菜单；已选资源失效时回到主菜单                                                         |
| footer.menu_name                  | menuSelect；空                               | 空值不显示额外页脚链接组，不复制顶部菜单全部项目                                               |
| footer.description                | textarea；空                                 | 空值使用站点副标题，均为空则隐藏                                                               |
| footer.start_year                 | number；空                                   | 可选版权年份覆盖；空值取建站日期年份，再回退当前年。同年不重复，未来年份不生效                 |
| footer.icp_number                 | text；空                                     | 空值隐藏，链接工信部备案入口                                                                   |
| footer.police_number / police_url | text / url；号码空，链接默认公安备案查询入口 | 号码为空隐藏；链接留空使用 `https://beian.mps.gov.cn/#/query/webSearch`，自定义链接优先        |
| footer.license_name / license_url | text / url；空                               | 两项均填写时显示内容许可链接；任一为空隐藏，不改变主题源码许可                                 |
| footer.show_updates               | switch；true                                 | 在驱动与可选许可说明下独立一行显示 Mochi Releases 入口；false 时隐藏                           |
| blog.author_name                  | userSelect；空                               | 博客侧栏展示作者，空值或资源失效时显示站点身份；个人主页名称缺省时按下方 home 字段规则取值     |

独立站点主页还提供以下设置：

| 设置键                                                   | 类型／默认                        | 作用与缺省行为                                                                                                                                          |
| -------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header.home_page                                         | singlePageSelect；空              | 支持原生清空；空值显示默认首页并链接根路径，所选页不可公开访问时同样回退                                                                                |
| home.welcome / english_name / chinese_name / description | text / text / text / textarea；空 | 欢迎语默认“嗨！🤟”，固定前缀 “I'm”；主页名称缺省取 blog.author_name 对应作者，未选择时取当前主页作者，作者失效回退站点标题；描述回退站点副标题          |
| home.about_page                                          | singlePageSelect；空              | 关于页仅在所选页面已发布且 PUBLIC 时显示                                                                                                                |
| home.technologies / tools                                | array；空                         | 每项 name、icon、url、hover_color；两组分别配置，以竖线分隔；有图标时显示图标及可访问名称，否则显示文字；悬停色也用于键盘聚焦，空值取强调色；无数据隐藏 |

页面、菜单及作者选择器均支持原生清除，placeholder 表达空值效果；清除后仍按上述规则隐藏或回退。静态模式和字号始终保留一个选择。内容许可帮助提供 [Creative Commons 许可目录](https://creativecommons.org/licenses/) 入口，不替用户选择或写入许可。

表单文案与控件约定见[后台配置表单](../design/DESIGN_SPEC.md#后台配置表单)。

图标采用 Halo `iconify` 组件的 `format: dataurl`，读取保存对象的 value，无需运行时 Iconify CDN。菜单和独立页选择器保存资源名而非手填 URL；作者选择器保存用户名。设置值保存后供后续页面读取；主题元数据或设置表单变更后才需要重载主题配置，UI 扩展更新还需刷新 Console。

正文宽度已收回主题布局管理：不再提供 `post.body_width`，已保存值不再影响渲染，无配置迁移或删除操作。字号旧 `large` 从桌面20px统一为18px；其他配置键、图片地址与原生数据不变。

外观与阅读字段如下，明暗默认蓝色，背景按配色协调：

| 设置键                           | 类型／默认                                                       | 作用与缺省行为                                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| basic.accent_preset              | select；mochi                                                    | 浅色方案：mochi 晴空蓝、purple 鸢尾紫、forest 青竹绿、rose 石榴红、wheat 琥珀金、sunset 落日橙、sakura 蔷薇粉、custom；保留原存储键 |
| basic.accent_preset_dark         | select；inherit                                                  | 深色方案：inherit 默认沿用浅色方案的深色版本；可独立选 mochi 晴空蓝、purple 鸢尾紫、forest、rose、wheat、sunset、sakura、custom     |
| basic.accent_light / accent_dark | color，六位 HEX；空                                              | 仅对应模式为 custom 时显示；深色 inherit + 浅色 custom 时显示独立的深色颜色；空或非法值回到对应模式完整蓝色方案，隐藏不清空         |
| basic.grid_background            | switch；true                                                     | 页头、主页和页脚的装饰网格；false 仅去网格，保留底色                                                                                |
| basic.motion                     | radio；full                                                      | reduced 停用页面入场、数字递增、封面与明暗圆形过渡，保留交互反馈；系统减少动效仍优先                                                |
| footer.show_social               | switch；true                                                     | 控制页脚手动社交链接；RSS 不受此开关影响，个人主页首屏不重复展示                                                                    |
| home.show_statistics             | switch；true                                                     | 显示首屏写作统计卡片；关闭时不执行专属请求或加载统计脚本                                                                            |
| blog.sidebar_modules             | checkbox 多选；profile, stats, categories, tags                  | 根路径博客列表及分页的资料、统计、分类、标签；空数组移除侧栏；关闭模块跳过专属 Finder，手机仍隐藏侧栏                               |
| blog.show_card_cover             | switch；true                                                     | 博客列表是否渲染卡片封面，关闭时同时移除封面布局类。分类与标签归档缩略图独立                                                        |
| blog.show_mobile_card_cover      | switch；true                                                     | 总开关开启时，可单独在小于 768px 的视口隐藏封面，标题和摘要使用可用的整行宽度                                                       |
| blog.card_meta                   | checkbox 多选；date, author, categories, visits, likes, comments | 仅博客列表及其分页的卡片元信息；空数组隐藏信息行，原生文章数据不变                                                                  |
| post.body_size                   | radio；standard                                                  | small 15px、standard 16px、large 18px；旧 comfortable 显示为较大并仍为18px；正文与标题协调缩放，代码独立字号                        |
| post.show_cover                  | switch；true                                                     | 控制正文前的封面及其图片预览入口；正文内容、Halo 文章封面数据与分享海报仍可使用原图                                                 |
| post.meta                        | checkbox 多选；author, date, visits, comments, likes             | 文章详情标题下的真实作者、日期、阅读／评论数，以及底部点赞数；空数组全部隐藏，不关闭评论和点赞，海报仍有作者／日期                  |

兼容处理仅在消费点区分值：新字段不存在时使用上述默认；显式 `false` 和空数组保留关闭／清空，空字符串按字段说明回退，不以默认值覆盖已保存输入。主题不再读取旧认证插画设置。主页插画模式与图片字段已移除，模板不再读取旧配置，主题不再分发主页插画资源。

条件字段使用 FormKit `preserve: true`，切换模式／开关和保存后重开均保留颜色、附件、作品列表、照片设置、许可及公安备案链接；每个顶层表单节点使用稳定且跨组唯一的 key，避免分组切换时控件复用错位。分区装饰不包裹输入节点，维持 Halo 仅提取 `formSchema` 直接子项默认值的契约。全局表单通过 FormKit `$get` 与 `__raw__sectionsSchema` 联动当前浅色强调色，以样式对象设置变量；不拼接用户输入为 CSS 文本。

其他五组使用 [Halo 主题 UI 扩展](https://docs.halo.run/developer-guide/theme/ui-plugin)注册的 `MochiSettingsAccent` 展示组件，由 FormKit `$cmp` 挂载。进入页签时通过官方 API 客户端读取 `theme-mochi` 的 JSON 配置，仅取已保存的 `basic.accent_preset`／`accent_light`；组名限于五个固定值，颜色限于已知预设或六位 HEX，再生成当前 Mochi 表单范围的 `--color-accent` 规则。未保存的全局预览不传播，离开页签移除规则并取消请求，不新增输入节点、存储键或配置写入。Halo 仅加载启用主题的 UI provider；未启用或扩展未加载时使用原生表单，已启用但配色请求失败时沿用默认蓝色。配置 CSS 从 UI 扩展入口导入，保留 Mochi 表单选择器范围；扩展复用 Halo 的 Vue 与 API 客户端，使用官方 bundler 生成 `ui-plugin/dist/` 清单、ESM 脚本和内容哈希 CSS，参与串行开发构建与 ZIP 校验。`settings.yaml` 不引用固定样式地址或手动版本号；更新扩展后须完整刷新 Console。

`accent_preset` 继续决定浅色，缺省为 mochi（晴空蓝）；`accent_preset_dark` 缺省继承它，默认明暗均为蓝色。mochi 的深色由原来的紫色调整为蓝色，需要紫色时选择 purple（鸢尾紫）；不增加旧方案选项或迁移存储键。新增 wheat（琥珀金）、sunset（落日橙）、sakura（蔷薇粉）均提供明暗版本；橙、绿、粉、红的浅色强调色为 `#EA580C`、`#16A34A`、`#DB2777`、`#DC2626`，不统一压暗；黄色由偏亮的 `#EAB20C` 调整为 `#C28303`，标题、导航、分类、链接与按钮背景统一使用它，不保留灰色小字特例。按钮通过 `--color-accent-solid`／`--color-on-accent` 统一使用实色背景和白字；`--color-accent-focus` 独立校正焦点，原生勾选及评论插件保留固定白字适配背景。橙／绿／金黄浅色小字及对应白字按钮不满足普通文字4.5:1，明确保留这一原色／白字取舍；普通正文及焦点仍检查4.5:1。已保存的 forest／rose／custom 及两份 HEX 保留。明确的深色选择优先，切换浅色不会覆盖它；继承自定义仍使用 `accent_dark`，不复用 `accent_light`。

配色在浅色保留白色阅读区、为页头／页脚和浅底染色；深色协调页面、卡片、浅底、装饰区、导航／菜单、边框和网格线，蓝色与紫色均采用稍亮的灰蓝基底并按种子染色，紫色保留紫灰倾向。颜色派生基于这些实际表面，主题链接、浅底、悬停、实色按钮和焦点共用 tokens；评论和搜索沿用现有公开变量，插件不能独立配置的状态限制见后文。配色、网格、字号和动效偏好在 head 内联脚本中于首屏绘制前应用；无 JavaScript 时使用同一蓝色基础外观和系统减少动效样式，服务端模块显隐仍生效。没有新建访客存储项。

所选主页与关于页通过 `singlePageFinder.list(page, 100)` 查找已发布且 PUBLIC 的目标，未找到时继续下一页，不限定页面总量。Halo 2.27.2 的 `getByName` 对已删除资源返回 404，不能作为失效配置的空值回退；此查找只在已配置资源名时执行。

`basic.social_links` 仅在页脚按显示开关呈现，个人主页首屏与博客作者／站点资料卡不重复显示。PluginFeed 可用时页脚自动追加 RSS，手动社交开关不改变 RSS。每条链接可选 `hover_color`，悬停和键盘聚焦时为图标着色，留空使用主题强调色。增强图标使用原有 Iconify 图形的单色遮罩，无脚本时保留原图与链接。

文章顶部导航用 AnnotationSetting 绑定 `content.halo.run/Post`，键为 `mochi.theme.halo.run/show-top-navigation`，值只能是字符串 `"true" / "false"`，缺省 true。仅关闭顶部，底部不受影响；不再增加同义主题开关或多层覆盖优先级。

访客主动明暗选择以 `mochi.color-scheme` 保存 light/dark，优先于后台默认；没有主动值时，system 随系统变化。存储不可用仅影响跨访问保存，不影响本页切换。

依据：[设置表单](https://docs.halo.run/developer-guide/theme/settings)、[FormKit 组件](https://docs.halo.run/developer-guide/form-schema)、[注解表单](https://docs.halo.run/developer-guide/annotations-form)。

### 文章互动与分享

`post.share_channels` 为checkbox多选，默认 `wechat, qq, weibo, x, telegram, facebook, poster`。字段不存在时显示全部；显式空数组隐藏可选渠道，但始终保留首项“本链”复制按钮。仅文章详情加载互动脚本；二维码依赖按首次预览惰性加载。

顶部元信息的评论数来自 `post.stats.comment`，底部点赞数来自 `post.stats.upvote`；数字是本次服务端渲染快照，不查询非公开评论。评论功能不可用时隐藏评论入口。点赞调用 Halo 原生 `POST /apis/api.halo.run/v1alpha1/trackers/upvote`，JSON为 `group=content.halo.run`、`plural=posts`、`name=post.metadata.name`；成功才增加显示数字并显示成功 Toast，重复点击只提示已点赞，失败通过主题 Toast 提示并恢复按钮重试。成功后以 `mochi.post-upvote.<name>` 记忆本机状态，阻止同页并发与本机重复，不实现取消点赞或跨设备去重；存储不可用时仍保留本页防重复。

分享以 `post.status.permalink` 解析HTTP(S)绝对链接并去掉目录锚点，查询参数保留。微信／QQ生成本地二维码；微博、X、Telegram、Facebook使用URL编码的分享参数和新窗口链接，不代发内容。海报使用当前公开标题、摘要、站点、作者、日期和二维码，本地Canvas生成PNG，保持纯文本绘制，不加载远程图片或上传第三方。复制成功在按钮内反馈，2秒后恢复“本链”，连续复制重新计时，关闭弹窗清理；仅复制失败时显示并选中链接供手动复制。海报下载入口位于预览标题右侧，生成完成才显示；图片生成失败在预览区域显示可重试提示。无JavaScript时隐藏分享和点赞按钮，保留原生评论链接及静态点赞数。

## 原生数据与统计

| 场景                   | 数据合同                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首页、标签、作者及归档 | 使用对应路由模型和原生分页；遵循 Halo 当前访问者的内容可见性                                                                                                                    |
| 首页展示作者           | `contributorFinder.getContributor(name)`；文章正文署名始终取 owner，不使用博客展示作者配置                                                                                      |
| 四项全站统计           | `siteStatsFinder.getStats()` 的 visit/post/comment/category；visit 是访问计数汇总，不是 UV                                                                                      |
| 分类集合               | 路由 `categories` 为分类树根节点；精确卡片篇数取对应分类查询 total                                                                                                              |
| 分类详情               | 路由 posts 已包含按 Halo 级联规则可纳入的后代文章；尊重 preventParentPostCascadeQuery，计数用 posts.total                                                                       |
| 分类面包屑             | `categoryFinder.getBreadcrumbs(name)` 去掉最后的当前分类，只显示祖先 permalink；详情直接展示原生 posts                                                                          |
| 标签集合与作者详情     | 全部路由 tags 的 `postCount` 为原生关联数；作者路由是 `UserVo`，读取 `author.spec.displayName/avatar/bio`，不同于文章 owner 的 ContributorVo                                    |
| 普通页与关于页         | `singlePage.spec.title`、`singlePage.content.content`；关于页摘要为 `singlePage.status.excerpt`，不读取 post                                                                    |
| 相邻文章               | `postFinder.cursor(name)`，previous 更早、next 更新；相同发布时间不会互为邻居，不另造主题排序                                                                                   |
| 主页近期写作／最近瞬间 | `postFinder.list`／`momentFinder.list` 按 `spec.publishTime`／`spec.releaseTime` 倒序、name倒序稳定排序，最多4篇／4条；独立开关，仅开启时查询，瞬间还要求 PluginMoments ≥1.19.0 |
| 内容增强               | 渲染已有 HTML，不重建正文数据层、Markdown 或 MDX                                                                                                                                |

列表卡片的分类标签来自 `entry.categories`；通过 `categoryFinder.getBreadcrumbs(name)` 的根到当前节点路径识别已关联的祖先，父子同时关联时仅展示更具体的后代，互不隶属的分类保留原顺序。不把未关联的子分类补给文章，不使用已弃用的 `spec.children` 推断层级。此展示规则不改变文章原生分类、筛选口径。

主页近期预览保留 Finder 的发布与访问规则，并额外只接受 `spec.visible == PUBLIC`，文章排除 `status.hideFromList`，避免作者登录后显示自己的私密内容。两类查询保持固定页大小（4／4）；若被过滤的条目导致不足，仅继续下一页，填满或无下一页即停止，不预取全站。文章链接使用 `status.permalink`，首篇摘要为 `status.excerpt`；瞬间链接使用 `/moments#metadata.name`，与现有瞬间页锚点一致。瞬间标签直接取 `spec.tags`，放在日期前；从 `spec.content.html` 提取短文本时，先移除编辑器嵌入的 `a[class="tag"]` 及媒体内容，再去除 HTML 标记，不按标签名称替换普通正文。输出先转义再保留字符引用为文本；主页只显示最多两行纯文本，不执行富文本或加载媒体。空栏通过CSS隐藏并收拢，不依赖前端查询或脚本。

查询依据：[Halo 2.27.2 PostFinder](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/PostFinderImpl.java)、[Moments 1.19.0 主题接口](https://github.com/halo-sigs/plugin-moments/blob/v1.19.0/dev/theme-api.md)。

分类树 postCount 是递归累加，父子重复关联可能重复计数；不能当作去重总量。分类集合每个顶级节点使用一次 `postFinder.list({categoryName, page:1, size:3})`，复用 `total` 作为准确篇数、`items` 作为最多三张纸，悬停或聚焦时前层展示首篇标题；沿用原生排序与访问者可见性，不称为严格最新三篇。集合卡片不显示子分类数量；简介缺省时输出本地化的固定文案。其他仅需计数的位置保留 `size:1` 查询。正文使用 Halo Finder 按当前身份和权限返回的展示数据；主题不在文章侧栏查询或渲染评论摘要。正文原生评论组件保留自身的排序、可见性与提交契约。

归档使用路由 `archives` 的年／月／文章分组，年月入口从 `site.routes.archivesUri` 生成，同一链接支持普通导航和 Swup，月份补足两位。所有原生文章列表共享数字分页；数字页的路径来自当前模型 `nextUrl`，不套用首页根路径。这依照 Halo 2.27.2 的 [PageUrlUtils](https://github.com/halo-dev/halo/blob/v2.27.2/api/src/main/java/run/halo/app/theme/router/PageUrlUtils.java)：`nextUrl` 始终带末尾 `/page/{number}`，包括末页；仅去掉最后一段分页后缀，保留前缀里的同名片段。分类／标签详情说明由固定 i18n 文案插入当前名称，不读取自定义描述，不修改后台分类资料。标签云关联数与按当前访客可见性查询的详情 total 不强行等同。

单页评论由 `haloCommentEnabled` 决定，`halo:comment` 使用 group=`content.halo.run`、kind=`SinglePage`、name=`singlePage.metadata.name`；关闭时不输出评论区或跳转入口。目录与正文只依赖当前单页，没有 Post 相邻、推荐或元信息查询。

依据：[归档模型](https://docs.halo.run/developer-guide/theme/template-variables/archives)、[分类 Finder](https://docs.halo.run/developer-guide/theme/finder-apis/category)、[作者模型](https://docs.halo.run/developer-guide/theme/template-variables/author)、[独立页模型](https://docs.halo.run/developer-guide/theme/template-variables/page)、[错误模型](https://docs.halo.run/developer-guide/theme/template-variables/error)。

依据：[PostFinderImpl](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/PostFinderImpl.java)、[分类级联](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/content/impl/CategoryServiceImpl.java)、[全站统计](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/SiteStatsFinderImpl.java)。

### 写作卡片的数据任务

首屏写作卡片启动一次顺序分页，重复加载复用在途请求或本页成功结果：

```text
GET /apis/api.content.halo.run/v1alpha1/posts
page=1 起递增，size=100
fieldSelector=spec.visible=PUBLIC
fieldSelector=status.hideFromList!=true
sort=spec.publishTime,asc
sort=metadata.name,asc
```

使用 URLSearchParams.append 保留重复参数，按 hasNext 继续。接口已经限制已发布、未删除文章，但登录作者可能看到自己的非公开内容，因此显式 PUBLIC 不能省略。ListedPostVo 不含正文，但包含分类、标签、作者等，接口没有字段投影。

每页即时聚合并释放原对象，文章名去重；仅保留卡片时间范围内的日期、标题和永久链接，不保留全文或全站文章对象，不持久缓存、不轮询。任务完整完成后显示卡片结果；失败不暴露部分总量，手动重试从第一页开始，离开页面取消在途请求。成本约 ceil(N/100) 次请求及 O(N) 处理；原生分页不是事务快照，不引入快照后端来处理加载期间恰好发文的情况。

- 写作卡片：包含当前月的最近12个日历月，从最早月份1日到今天；每月分1–7、8–14、15–21、22–月末四段，当前段截止今天，未来段禁用。发文天数对范围内发布日期去重；公开文章总数及 stats.visit 之和使用全时段同一公开集合，累计阅读不是UV或期间访问量。标题用textContent，链接仅接受HTTP(S)永久链接，不读取正文、不显示总字数。

日期使用 metadata.labels 中的 `content.halo.run/archive-year/archive-month/archive-day`，由 Halo 按服务端时区生成。当前日期也由服务端输出，不使用访客时区重新划日，起止日均包含。卡片只统计公开且未隐藏的文章，不等同于包含非公开内容的全站总量。

依据：[公共文章接口](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/core/endpoint/theme/PostQueryEndpoint.java)、[可见性解析](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/router/DefaultQueryPostPredicateResolver.java)、[归档日期生成](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/core/reconciler/PostReconciler.java)。

## 快捷操作与随机文章

快捷操作只在共享主题外壳挂载，由鼠标右键打开，无额外点击或键盘打开入口；覆盖导航及子菜单、主题按钮、普通正文／代码、文本字段、评论阅读／编辑内容。通用 `html(head, content)` 消费者的 `.plugin-content` 内部保持原样。事件通过 `composedPath()` 排除文件／日期等原生专用控件、dialog／popover 和已处理事件；仅允许 `.comment-body` 中公开 `comment-widget` 的开放路径通过组件边界，不查询或改写其 Shadow DOM。其余 Custom Element／ShadowRoot 和封闭评论组件保留原行为。标准文本字段使用 selectionStart／selectionEnd 保存光标或选区；contenteditable 使用浏览器 Selection／Range（开放 ShadowRoot 优先 getComposedRanges）保存并恢复，不重建编辑内容、不发送 input 事件。密码字段不读取或复制选中文字。组件可在自己的根使用 `data-native-context` 声明保留区。Halo 原生认证页面及 Halo 用户中心、控制台不提供该菜单。原生 Popover 提供顶层，右键坐标仅做视口内约束，不避让导航导致错位；不支持 Popover 的浏览器保持原生右键。

搜索同时要求 `pluginFinder.available('PluginSearchWidget')`、主题搜索入口和运行时 `window.SearchWidget.open` 可用。主题注册 `Ctrl/⌘+F`：搜索关闭时打开，已打开时通过导出的 `SearchModal` 公开宿主属性 `open`／方法 `close()` 关闭，并且不取消该真实按键事件，让浏览器执行原生查找；不伪造浏览器命令，不穿透 Shadow DOM。长按重复不反复开关，编辑区／其他插件／原生 dialog 保留按键行为。此快捷键独立于快捷菜单开关，Halo 原生认证页没有主题搜索入口，插件缺失或无法识别上述宿主能力时不拦截。

Search 1.8.0 的 `open(options)` 不预填输入框，主题不提供选区搜索、不访问插件内部输入框。公开依据：[Widget 入口](https://github.com/halo-dev/plugin-search-widget/blob/v1.8.0/packages/widget/src/index.ts)、[SearchModal 导出组件](https://github.com/halo-dev/plugin-search-widget/blob/v1.8.0/packages/search-widget/src/search-modal.ts)、[SearchForm](https://github.com/halo-dev/plugin-search-widget/blob/v1.8.0/packages/search-widget/src/search-form.ts)。

普通选区在打开菜单时捕获原文，保留换行；评论正文与编辑区的选区通过事件已公开的 ShadowRoot 调用 `getComposedRanges`，避免浏览器将普通选区重定向到宿主后误判为不透明内容。普通 HTTP(S) 链接提供新标签页打开（noopener/noreferrer，由浏览器决定标签／窗口形态）及完整地址复制，保留目标链接的 query/hash。图片使用浏览器 `currentSrc || src`，仅 HTTP(S) 资源提供打开和地址复制，不下载二进制或请求跨域权限；封面与原图不同的图库复制当前封面资源地址。图片优先于包装链接，button／summary 内头像不作为图片目标。链接及图片场景隐藏当前页复制，普通区域恢复。下载及非 HTTP(S) 链接／图片使用原生菜单，Shift＋右键始终不拦截。顶部评论图标只在文章有 `haloCommentEnabled` 且已渲染有效评论区域时显示，复用原 `data-comment-jump`，不定位插件内部编辑节点；菜单不提供文章分享，原文章分享入口不变。复制当前页面时，文章／单页使用服务端永久链接，其他页面保留路径与查询，统一去除 hash；与分享共用 HTTP(S) 链接处理。复制失败显示选中的多行文本字段，不调用已弃用的复制命令。

`postFinder.random(maxSize)` 自 Halo 2.24.1 提供，2.27.2 接受1–100。固定版本源码中它按原生可见范围抽一页再打乱，可能补取首段；登录作者的范围包括自己的非公开文章，且方法不附加隐藏列表筛选。它在服务端模板执行，模板解析缓存与 HTML／CDN 响应缓存也不是同一层。为实现每次点击重新抽取且明确限定公开文章，本功能不预埋 Finder 候选链接，采用既有公开文章分页接口：

```text
GET /apis/api.content.halo.run/v1alpha1/posts
size=1&page=1
fieldSelector=spec.visible=PUBLIC
fieldSelector=status.hideFromList!=true
fieldSelector=metadata.name!=<当前文章名>  # 仅文章页
sort=metadata.name,asc
```

Halo 原生服务限制已发布、未删除，再与上述公开筛选相交；不自建权限判断。首请求取得总数及第一条，使用 `Math.random()` 抽取1到total的页码；抽中第一页复用结果，否则以相同条件读取该页。每次点击最多两次请求、最多下载两条 ListedPostVo，无全文／全站清单、候选集或持久缓存。请求使用 `cache: no-store`，关闭功能没有查询，离页取消待完成请求；并发点击不重复发起。

没有其他候选或查询间删除导致空结果时只反馈，不刷新当前文章、不循环重试；失败保留原菜单操作可重试。跳转使用返回的真实 permalink，在当前标签页进行。该方案在点击时重新查询，不受主题 HTML 中固定链接或模板解析缓存影响；部署层若另外缓存公开 API，需要由站点管理其响应缓存。两次查询不是事务快照，不宣称并发内容变化下的全站严格均匀随机。

依据：[Finder 公开文档](https://docs.halo.run/developer-guide/theme/finder-apis/post#randommaxsize)、[2.27.2 Finder 实现](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/PostFinderImpl.java)、[2.27.2 可见性](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/router/DefaultQueryPostPredicateResolver.java)、[公开分页与条件交集](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/PostPublicQueryServiceImpl.java)。

## 认证和用户入口

认证反馈保留 Halo 原生归属，不转发到 Mochi Toast。按 Halo 2.27.2 模板和脚本核对：

| 页面／操作                                     | 保留的反馈及原因                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| 登录失败、注册校验、TOTP、OAuth 绑定与完善资料 | 表单顶部 alert、字段错误或流程说明；用户需要在原位修正输入或选择恢复入口 |
| 登录成功                                       | 原生目标跳转，不额外猜测或播报成功                                       |
| 退出确认、切换身份                             | 原生确认与取消入口，不改为短暂提示或自动提交                             |
| 注册、密码重置完成后返回登录页                 | 原生跨页结果 alert 保留在表单内                                          |
| 登录／注册／完善资料发送邮箱验证码             | Halo 自带 Toast 与发送按钮倒计时；不覆盖原生函数或监听 DOM 后再次转发    |
| 找回密码发送邮件、设置新密码                   | 原生字段错误、发送结果页与下一步入口；成功说明需要持续可读               |
| 明暗、语言及密码可见性切换                     | 保留可见状态变化，不增加成功提示                                         |

以上为反馈归属分析，不代表已完成邮件发送、TOTP、OAuth 或身份切换的端到端验收。依据：[Halo 原生验证码 Toast 与倒计时](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/resources/static/js/main.js)、[登录结果片段](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/resources/templates/gateway_fragments/login.html)、[找回密码发送结果](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/resources/templates/gateway_fragments/password_reset_email_send.html)。

共享导航在 768px 起展示匿名访客的原生 `/login` 链接，小于该宽度时由控制中心调用同一个登录入口，已登录菜单复用服务端按权限输出的链接。普通点击打开主题 dialog，用同源 iframe 加载 Halo 表单，将当前路径、查询和锚点作为 `redirect_uri`。登录、注册、找回密码及站内挑战在框内导航，返回登录时继续携带原文地址。三个表单之间的站内链接在新表单样式、配色和尺寸就绪后替换当前内容。弹窗从主题页读取生效的颜色变量，同步到同源表单；明暗或访客配色变化时，也会更新切换中仍可见的表单。原生 POST 仍在提交表单的文档内执行。弹窗样式加载失败时打开对应的 Halo 原生页面。表单提交、校验、验证码和会话由 Halo 处理。框内回到原路径和查询且服务端已渲染登录用户标记后，刷新外层原文。第三方授权使用顶层窗口，禁用脚本时使用原生链接。主题只增强共享导航入口，评论等组件使用各自的登录交互。

服务端区分匿名与已登录。已登录者有 /uc 和 /logout。导航退出在弹窗中通过 GET /logout 载入原生确认表单，取消时关闭弹窗，POST 退出成功后刷新原页并显示访客入口。Console 入口通过同源 GET `/apis/uc.api.halo.run/v1alpha1/users/-` 的角色信息按原生规则判断：

- super-role 允许。
- 否则角色非空且每个角色均标记 `rbac.authorization.halo.run/disallow-access-console: "true"` 时禁止。
- 其余按原生允许规则；查询失败保留用户中心，不推断为管理员。

导航通过服务端认证身份读取当前用户的 `contributorFinder` 头像。自定义头像随 HTML 输出并占用固定尺寸；无头像或图片加载失败时显示继承配色的人物徽标。后台入口单独读取角色信息，匿名状态无需该查询。头像读取依据见 [Halo 2.27.2 ContributorFinder](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/ContributorFinderImpl.java)。

入口显示不代替服务端授权；不持久化完整用户或角色响应。认证页面与 setup 由 Halo 渲染。

依据：[认证文档](https://docs.halo.run/developer-guide/theme/template-variables/auth)、[Halo 角色判据](https://github.com/halo-dev/halo/blob/v2.27.2/ui/src/utils/role.ts)、[认证公共资源](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/resources/templates/gateway_fragments/common.html)。

## 插件版本与启用条件

下表记录已核对的插件契约版本，不代表所有版本均通过运行验收。模板对主页最近瞬间显式要求 Moments >=1.19.0，对主页精选照片要求 Photos >=2.1.2，对留言页要求 comment-next >=1.1.1；其余行不单凭核对版本推导最低要求或未来兼容性。普通评论使用 `haloCommentEnabled`；普通主题页面先用 `pluginFinder.available(id)` 检查启用状态，再调用专属 Finder。插件专属模板由对应插件已注册的路由提供模型与 Finder，不单独注册替代路由。主题生成入口按可用性隐藏，站长手写菜单保持原样。

| 能力           | 核对版本      | ID／入口                                       |
| -------------- | ------------- | ---------------------------------------------- |
| Search         | 1.8.0         | PluginSearchWidget；SearchWidget.open()        |
| Comment        | 3.4.0         | haloCommentEnabled 与 halo:comment             |
| Links          | 2.5.0         | PluginLinks                                    |
| Moments        | 1.19.0        | PluginMoments                                  |
| Photos         | 2.1.2         | PluginPhotos                                   |
| Comment Next   | 1.1.1         | PluginCommentNext；留言自定义模板最低要求1.1.1 |
| Shiki          | 1.5.1         | shiki                                          |
| KMath          | 0.3.5         | plugin-kmath；按本机 JAR 契约核对              |
| Diagram        | 1.5.2         | text-diagram                                   |
| LightGallery   | 1.2.1         | PluginLightGallery                             |
| Feed / Sitemap | 1.5.0 / 1.3.0 | PluginFeed / PluginSitemap                     |

表内已核对版本声明的 Halo 最低要求均不高于 2.27.2。安装包存在、spec.enabled 或静态契约核对均不证明运行启用与交互成功；实际版本和测试结果写入验收证据。

### Links

GET /links?group=资源名，模板模型 links、simpleGroups、groups、group、linksTitle、csrfToken、linkApplicationEnabled。主题使用原生 links 模型渲染头像汇总，groups 模型渲染分组与卡片；分组和组内条目均沿插件 priority、creationTimestamp、name 排序，未分组由原生 groupBy 追加在最后，空组隐藏。前台没有分组筛选控件；已有 group 查询仍限定展示对应组。

AnnotationSetting 为 `core.halo.run/Link` 注册 `theme-mochi/link-cover` 附件字段，接受单个图片 URL，沿用已有同名元数据；为 `core.halo.run/LinkGroup` 注册 `theme-mochi/show-link-cover` 开关，保存字符串 `"true" / "false"`，缺省 false。开关统一控制组内封面区域；未分组为插件合成分组，没有可编辑开关，使用紧凑卡片。字段重载使用 Halo 主题配置重载，不迁移或删除已有元数据。

申请要求 application.enabled 与 application.selfSubmission.enabled 均开启。GET /links/apply/captcha 获取验证码及 cookie，POST /links/apply/submit 使用 URL-encoded 表单，保留 CSRF、验证码及插件限制。字段为 url、displayName、logo、description、email、backlink、feedUrls、captchaCode；结果由插件重定向 /links?applied=...。默认模板没有申请表单，主题需要提供其 UI。该接口没有封面或自定义 annotations 入参，主题不扩展提交字段；封面由管理员审核后配置。自动截图和网页元图抓取需要独立服务端能力，不作为当前主题的依赖。

2.5.0 的 `applied=success` 创建 PENDING 申请，主题表述为待审核；`disabled` 表示关闭。`error` 通过 `field/message` 区分字段与验证码，限流和审核容量没有独立机器码，按该版本原生消息区分。其页面模型不包含重定向结果或完整输入；增强层将页内申请区移入 Dialog，读取重定向 URL 并自动打开申请弹窗；成功结果使用主题 Toast，错误留在表单原位，保留当前表单，验证码在提交后重新获取，不保存邮箱等输入到浏览器存储。无 JavaScript 时申请区留在页内，原生提交仍有效，但详细结果和失败输入保留不可用。验证码图片通过原生 button 承载点击与键盘刷新，加载期间禁用重复请求，成功清空提示行；返回429、404或其他错误时分别说明限流、关闭或加载失败。

Links ≥2.5.0 的主题友链页接入 Swup。顶栏和页脚只接管常规打开无查询和锚点的站内 `/links` 链接。外站卡片继续新开标签，申请表单仍走插件原生接口与结果重定向。弹窗、滚动锁、监听和验证码请求随主内容卸载。已经提交的申请由 Halo 处理，旧页面的迟到响应不再提示或刷新验证码。关闭弹窗后可在同一页继续填写，离开页面后的重新进入使用空表单。

依据：[Links v2.5.0 分组 Finder](https://github.com/halo-sigs/plugin-links/blob/v2.5.0/src/main/java/run/halo/links/finders/impl/LinkFinderImpl.java)、[Links v2.5.0 LinkRouter](https://github.com/halo-sigs/plugin-links/blob/v2.5.0/src/main/java/run/halo/links/route/LinkRouter.java)。

朋友圈使用 Halo 独立页模板 `page_friends.html`。启用 Links ≥2.5.0 时，首批由 `linkFeedFinder.list({limit:12})` 服务端渲染。有条目才调用一次 `linkFinder.groupBy()`，用资源名匹配友站的显示名。续页只向匿名公共端点 `GET /apis/api.link.halo.run/v1alpha1/linkfeeds` 同时传入 `beforePublishedAt`、`beforeId` 及相同的 `limit`。沿用插件的时间及 ID 倒序和隐藏过滤，使用公开的 `publishedAt` 分日。文章仅展示纯文本标题和摘要，头像取 `authorLogo`，原文取 `url`。历史条目仅记录浏览深度、可见条目 ID 和偏移。

Finder 在公开关闭时也返回空页。主题先显示中性提示，脚本只在首批为空时补查一次；公共端点返回 404 时显示暂未开放，200 空页显示等待更新，失败保留中性提示。续页请求遇到 404 时收起原列表，其他失败允许原位重试。[Links v2.5.0 Finder 契约](https://github.com/halo-sigs/plugin-links/blob/v2.5.0/dev/theme-api.md#linkfeedfinder) · [公共 REST 契约](https://github.com/halo-sigs/plugin-links/blob/v2.5.0/dev/rest-api.md)

### Moments

列表 /moments 与 /moments/page/{page} 可携带 tag；模型 moments 提供 nextUrl/prevUrl，另有 tags/title。主题不提供标签筛选控件，不改变插件对已有 tag URL 的解释。原生 /moments/{momentName} 路由仍由插件管理，主题的 moment.html 仅将该地址引导回 /moments，不展示独立详情、分享或永久链接操作；不承诺恢复旧详情内的评论定位。主页瞬间预览链接到列表中以资源名标记的条目。

Moments ≥1.19.0 的主题列表从可局部切换页面的顶栏或个人主页的最近瞬间进入。主页链接保留真实 `#metadata.name`，切页在定位目标卡片时提供条目提示，返回主页恢复条目的视口偏移与焦点。列表分页沿用插件链接与查询参数，仅更新列表和页码。每次挂载对应的评论和媒体行为，离开后关闭预览并清理监听。已经提交的点赞保留服务器响应并更新可见列表，旧页面的提示在离开时结束。正文需要执行脚本或目标不具备支持标记时使用原生导航。

内容 HTML 与 medium 分离，medium 支持 PHOTO/VIDEO/AUDIO。显示 stats.approvedComment 和 upvote；评论 ref 为 group=moment.halo.run、kind=Moment、name=资源名。点赞 POST /apis/api.halo.run/v1alpha1/trackers/upvote，JSON 为 group=moment.halo.run、plural=moments、name。仅做同一浏览器防重复点击，不承诺跨设备唯一或取消点赞。

列表复用博客首页的数字分页，以服务端 nextUrl 的路径构造数字链接，保留其查询参数，上一页／下一页直接使用原生 prevUrl／nextUrl。支持局部导航时只替换当前时间线和页码，原生翻页与无脚本访问沿用同一组链接。卡片标签取 spec.tags，以带 `# ` 前缀的只读标签展示；增强脚本移除正文内重复的 a.tag，将 HTML 图片集中到正文下方，图注只在图片缺少替代文本时用于补全 alt，不改写插件数据。

点赞成功后记录本机资源名，不保存完整对象；成功、重复及失败使用主题 Toast。已赞入口仍可点击，重复只提示、不再请求或计数；等待中以 aria-busy／aria-disabled 表明状态并阻止并发，aria-pressed 表明已赞，失败恢复重试。

评论在条目下方展开，受 haloCommentEnabled 控制，禁用时只显示公开计数。服务端 halo:comment 输出放在惰性的 template 中，首次展开才挂载并执行该评论片段的原生初始化脚本；只激活该模板中的评论初始化脚本。收起保留组件和当前输入，再次展开不重复挂载。各页条目采用相同流程，不调用评论插件私有 API；无脚本显示评论依赖说明。

依据：[Moments v1.19.0 路由](https://github.com/halo-sigs/plugin-moments/blob/v1.19.0/src/main/java/run/halo/moments/MomentRouter.java)。

### Photos

列表 `/photos?page=...&size=...&group=...`，旧分页路径重定向到 query 形式。列表模型 `photos/groups/title/photoUrl`，筛选链接由 `photoUrl.list(group)` 生成；增强层根据 URL 标记当前组。分组与分页获取原生列表 HTML，仅替换图库结果；追加沿 `nextUrl`，不在客户端筛选不完整的全部数据。追加增强初始化成功后隐藏原生分页导航，只保留“点击加载更多”，不显示重复的追加成功或末页提示，加载与失败重试仍在原处；禁用脚本时仍可原生翻页。

2.1.2 路由直接渲染 `photos/photo`，没有内置模板回退。主题保留 `photo.html` 作为旧 `/photos/{name}` 地址的过渡模板，使用模型中的 `backUrl` 返回图库，保留分组、页码和每页数量；不再提供独立详情内容或入口，错误组仍遵循插件重定向。公开 PhotoVo 没有封面宽高，EXIF 只有原图宽高且缺少方向字段，不能可靠地作为显示比例；列表不从 URL 猜测尺寸，也不把原图比例套给封面。首三张展示图片 eager，其余 lazy，不额外请求全站图片。

已加载的同一展示 URL 复用 naturalWidth／naturalHeight，切组时使用本页 Map，并在当前 history state 的 `mochiPhotoSizes` 最多保留100条，解析列表后立即恢复，保留其他历史字段。资源同 URL 变化时按实际加载尺寸纠正；无记录首次访问仍可能改变高度。无脚本采用自然比例 Grid，脚本按实测高度增强瀑布流，仍可能收紧行间空白；不承诺首次未知图片零位移。列表卡片的原生链接指向 `spec.url`，无脚本和灯箱模块加载失败时由浏览器直接打开图片。

Photos ≥2.1.2 的主题图库与主页、阅读页可通过 Swup 往返。挂载时接回分组、分页、追加和已记录的展示尺寸，离开时解绑并取消当前请求。图库内分组和分页仍由图库管理，成功后把已展示的 URL 同步给 Swup，前进后退依据当前路由交给对应处理方。图库按需加载 PhotoSwipe 5.4.4。灯箱先使用已加载卡片，再按 `/apis/api.photo.halo.run/v1alpha1/photos?page=...&size=100&group=...` 逐页读取公开清单；无 `group` 为全部，有 `group` 为组内，默认排序与原生列表相同。清单覆盖全部分页，补齐时按照片名称保持当前项，失败保留已加载照片并允许重试，关闭时取消请求。底栏隐藏滚动条，指针在底栏时滚轮与两侧箭头仅滚动缩略图；当前项变化时才自动定位，尺寸校正不抢回手动滚动位置。底栏使用 `spec.cover`，缺省时使用 `spec.url`，图片按需加载；大图仅加载当前与邻近项，只在原图 URL 等于已测量展示 URL 时复用自然尺寸。未知原图以局部 HTML 等待项加载，取得该资源的自然尺寸后通过公开 `refreshSlideContent` 展示；不使用 EXIF、裁剪封面或默认比例充当原图尺寸。清单补齐保留当前资源、尺寸与位置，仅使换位或资源地址变化的缓存项失效；计数在完整清单确认前显示“…”而非当前页总数。图片失败保留重试及安全的原图链接；清单失败仍可浏览当前集合。灯箱不提供详情或下载操作。

共享 `image-viewer` 封装局部图片加载与失败、焦点、公开 UI 图标和 `wheel` 事件；`image-thumbnails` 供图库与内容多图复用，完整清单读取及其反馈仍由图库独立管理。配色和控制区尺寸由[图片设计规范](../design/DESIGN_SPEC.md#展示图片与图表)维护。主图适应窗口时按 deltaMode 归一化滚轮，一段连续事件最多翻一张，220ms静止后允许下次，首尾不循环；已放大时交回库平移，Ctrl／Meta 和捏合保留库行为，单图不翻页。控制区高度不随清单状态文字改变，减少动效禁用开关和缩放过渡。参见 [PhotoSwipe 事件](https://photoswipe.com/events/)、[方法](https://photoswipe.com/methods/)和[公开选项](https://photoswipe.com/options/)。

PhotoSwipe 5.4.4 的开启动画依赖动画队列清空，期间加入缩放动画可能卡在 opening，直接调用关闭也会被忽略。主题在打开期间把 `zoomAnimationDuration` 设为0，收到 `openingAnimationEnd` 后恢复原时长。打开期间按关闭按钮或 Esc 的请求在打开完成后执行一次，沿用 PhotoSwipe 的公开关闭与回焦流程。减少动效下缩放过渡保持0。相关行为见 [Opener](https://github.com/dimsemenov/PhotoSwipe/blob/v5.4.4/src/js/opener.js) 和 [Slide](https://github.com/dimsemenov/PhotoSwipe/blob/v5.4.4/src/js/slide/slide.js)。

浏览进度在当前 history state 的 `mochiPhotoProgress` 保存路径、完整查询、从服务端起始页算起的成功批次数及可选条目锚点；与 `mochiPhotoSizes`、`mochiScroll` 和其他字段合并。重建后保留 SSR 首批，只顺序读取原生 nextUrl；每批立即插入，失败保留内容和续页重试，恢复中的停止入口取消后续请求。分组切换立即中止旧恢复，迟到结果不覆盖新组；切换失败重挂旧列表时保留其深度与 nextUrl。末页按当前数据收敛范围，不强制相同数量，不并发读取多页或添加任意页数上限。

依据：[Photos v2.1.2 路由](https://github.com/halo-sigs/plugin-photos/blob/v2.1.2/src/main/java/run/halo/photos/PhotoRouter.java)、[公开查询](https://github.com/halo-sigs/plugin-photos/blob/v2.1.2/src/main/java/run/halo/photos/PhotoQueryEndpoint.java)、[查询排序与筛选](https://github.com/halo-sigs/plugin-photos/blob/v2.1.2/src/main/java/run/halo/photos/PhotoPublicQuery.java)。

### 留言页与 comment-next

留言是 Halo `SinglePage`，在 `theme.yaml` 注册 `page_message.html`，不由主题注册新路由。页面标题取 `singlePage.spec.title`，描述取 `singlePage.status.excerpt`，永久链接由页面配置。创建独立页时选择“留言页”模板并发布即可。重载主题配置用于更新主题元数据或设置表单。`/message` 是推荐的页面地址。

Comment Next ≥1.3.0 时，顶栏与页脚指向站内 `/message` 的普通入口可局部打开使用留言模板的公开页面。自定义地址保留原生入站链接，直接打开符合条件的留言页后可进入已接入的站内页面。访问计数使用当前独立页的资源名。历史返回同宽度页面时，按离开时的便签墙与评论区高度暂时预留布局，恢复已读范围后按便签或评论区校正视口。访客已进行滚动等操作时取消位置校正。离开时取消公开墙和计数请求，清理图片对话框、事件与观察器。完整评论组件的编辑与提交由插件负责。

主题通过 `pluginFinder.available('PluginCommentNext', '>=1.1.1')` 判断可用性；主题页面模块就绪后立即读取公开墙，不等待 `comment-widget`／`comment-next` 注册、编辑器或插件配置请求。墙下通过 `<halo:comment group="content.halo.run" kind="SinglePage">` 绑定当前页 `metadata.name`，使用插件默认完整评论区。Halo 2.27.2 的 `haloCommentEnabled` 要求全站评论已开启、当前内容允许评论且有已启用的评论组件扩展。主题不关闭内置列表，也不接管其回复、排序、分页、登录、上传、验证码、审核及反馈；普通文章、页面和瞬间继续使用同一扩展点。[Halo 对评论可用性的判定](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/dialect/CommentEnabledVariableProcessor.java#L65-L85)

根留言读取 `GET /apis/api.commentnext.xhhao.com/v1alpha1/comments`，参数为当前主体及 `page`、`size=20`、`withReplies=false`、`sort=latest`；回复数量读取 `GET /apis/api.commentnext.xhhao.com/v1alpha1/comments/{commentName}/replies?page=1&size=1` 的公开 `total`。响应 `items` 是 `metadata/spec/owner/status` 结构，置顶另在 `pinnedItems`，按资源 ID 合并去重并保持置顶在前。翻页按服务端状态推进，某页全被过滤时继续顺序读取后页，不能误判结束；不扩大每页数量或预取全站留言，不把服务端 `total` 当作访客便签总数。

墙与完整评论区分别管理初始化状态。墙首次无内容的请求超过250ms才显示局部等待，加载／筛选完成后才判断空结果；失败结束忙碌并保留重试，刷新失败保留旧便签。组件存在时单独观察其注册，12秒未注册只在完整评论区提供刷新页面入口；迟到注册会撤下提示，不触发墙的重复读取。注册不代表插件内部数据已就绪，后续加载与错误由插件自己处理。评论关闭不阻止公开墙，插件不可用则不查询。返回 bfcache 页面重读公开数据，不建立跨页面或持久化正文缓存。当前历史条目的 `mochiMessageProgress` 以路径和 SinglePage 名称隔离，仅保存成功读取的 API 页深度及可选条目锚点。刷新／文档重建先读取并显示首批，再逐批补齐旧范围；沿用过滤后空页补读、置顶、去重和排序，不扩大每页数量。恢复失败保留已成功显示便签，重试从失败页继续；用户可停止，离页或新刷新使旧响应失效。局部刷新继续原有原子重读，失败保留旧墙。两类范围恢复均不改变 history.scrollRestoration、不添加历史记录或分享参数；完成后仅在没有主动交互且稳定条目仍存在时纠正位置一次，不抢焦点。未知媒体高度和数据重排仍可能移动内容。

局部历史返回留言时，浏览便签墙的条目恢复便签位置，从评论区离开的条目直接定位并聚焦「评论」区。便签加载期间使用同一落点，访客继续滚动后让出控制。原生回复框重挂载与草稿由插件管理。

留言墙使用客户端单一渲染路径。Halo `commentFinder.list(ref,page,size)` 的公开 `CommentVo` 不提供 Comment Next 的 `owner.role` 或独立 `pinnedItems`，不能直接等价替换。SSR 若后续实施，须先解决管理员身份、置顶分页、消毒与客户端续页衔接；不能用昵称或页面作者猜测身份，也不能让两套渲染反复替换首批内容。

公开墙要求 `spec.approved === true && spec.hidden !== true`，不能因当前登录者可见待审或私密内容而公开展示。根留言另排除 `owner.role === 'admin'`；首次读取时回复计数取 `status.visibleReplyCount`；原生回复成功后以匿名回复分页的 `total` 校正。主评论的持久化统计可能延迟，后续墙刷新不能覆盖已读公开总数；查询使用 `credentials: omit` 与 `cache: no-store`，不按提交结果盲目加一，不将待审或私密回复计入。这里的管理员由插件超级管理员／额外管理员配置确定，并不等同于任意 SinglePage 作者：公开 API 和 Halo Finder 会清除用户名，主题不能精确比较页面作者，也不通过昵称、头像或网站地址猜测。每位访客可展示多条独立留言，不做身份合并或首条去重。

便签底部的公开回复数量是普通文本，不生成评论锚点或绑定点击事件；查看、展开和翻页统一在墙下完整评论区进行。片段引用由插件原生功能处理，主题不调用 `replyTo()` 替换其语义，不排除便签正文的片段识别，也不自定义定位或拦截指针事件。只为挂载到 body 的 `.comment-next-snippet-trigger` 适配主题配色；尺寸、位置、显隐、选择及引用框仍由插件控制。在主评论编辑器中引用片段会形成新留言的上下文，并不自动绑定原留言作者或回复目标。原生评论列表自身的锚点偏移继续使用 `--comment-next-anchor-offset: 6rem`。

便签头像优先使用公开 `owner.avatar` 的 HTTP(S) 地址，缺失或加载失败时显示昵称首字。1.1.1的自动图案在插件内部头像组件生成，没有独立公开头像元素或生成函数；主题保留默认占位，不复制其私有算法、猜测身份种子或抓取评论组件内部头像。

主评论提交的 `halo:comment:created` 事件刷新公开墙；原生回复使用 `halo:comment-reply:created`，包括列表行内回复。该 window 事件不含主体或主评论 ID，因此只对当前页已加载的便签各重读一次公开回复总数，不增加轮询。重新读取失败保留原值并提供重试，取消或迟到的旧请求不能覆盖新计数。主题不插入提交结果，刷新便签不改变原生评论组件的草稿或回复目标。

便签正文由 `message-content.ts` 使用 DOMPurify 白名单清洗，直接插入清洗后的 `DocumentFragment`，不重新解析 HTML 字符串。仅保留段落、列表、引用、基础行内格式、代码、链接和图片；清除脚本、嵌入元素、任意样式、ID、事件和自定义控制属性。链接仅接受 HTTP(S)／mailto，图片仅接受 HTTP(S)，相对地址按当前页面解析；访客类名只用于识别插件图片／表情标记，随后替换为主题固定类名。正文位于 `.halo-richtext` 普通 DOM，编辑器的段落 div 和游离文本归一为 p；外层卡片使用 div 而非 li，避免插件片段匹配把作者、日期和计数包含在引用中。

普通图片保留有效宽度；成对有效的宽高属性用于加载前预留比例，超大尺寸按比例限制到4096以内，缺少宽度时移除普通图片的孤立高度。加载后由 CSS `height: auto` 保持自然比例，不将属性高度作为固定展示高度。旧留言若只保存宽度而没有有效高度，加载前无法准确预留比例，仍可能撑高便签；不猜测比例，也不建立跨页面正文或尺寸缓存。未链接图片通过主题原生 dialog 预览，支持键盘、关闭后焦点返回、原图链接及加载失败反馈，已有图片链接保持链接行为。图片预览层排除片段识别。

已保存的 `comment-next-lottie:` 图片元数据及有效宽高留给插件现有普通 DOM 适配器处理，1.1.1 的适配器在配置返回后扫描现有文档，并观察后来插入的普通 DOM，因此便签可先于插件脚本插入；脚本失败时文字、代码、图片及已有 Lottie 图片回退仍保留。动画来源策略、尺寸限制和运行资源由插件负责；主题不接受访客自定义元素，也不复制 Lottie 初始化器。动态追加便签沿用同一渲染与事件委托，计数更新只改文字，不移动卡片节点。

留言正文不使用 `<comment-next-content>` 的内部导出标签或 Shadow DOM。完整评论区继续使用 Halo 扩展点及公开 `--halo-cw-*` 配色变量；原生片段气泡的类名配色和 Lottie 图片标记按1.1.1核实，插件升级时须复验。异步便签追加后的已保存片段标记关联由插件负责，主题不承诺跨页定位或重建其锚点索引。无 JavaScript 时保留页面外壳、标题和描述，不用另一套 Finder 结果替代公开墙。

Wishboard 迁移条件集中在[用户指南](../USER_GUIDE.md#已使用-wishboard-的站点)；当前模板仅消费 comment-next 公开评论，不读取或转换旧插件数据。

依据：[comment-next 1.1.1 主题接入契约](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/README.md#独立使用评论框)、[公开组件方法](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/packages/comment-next/src/CommentNext.svelte)、[片段识别与排除](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/packages/comment-next/src/snippets/targets.ts)、[头像降级](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/packages/comment-next/src/avatar/fallback.ts)、[原生提交事件](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/packages/comment-next/src/CommentNextBaseComposer.svelte)、[公开查询与可见性](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/src/main/java/com/xhhao/comment/widget/comment/CommentNextCommentService.java)、[内容组件](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/packages/comment-next/src/CommentNextContent.svelte)、[普通 DOM Lottie 适配器](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/packages/comment-next/src/utils/lottie-content-adapter.ts)、[Halo 评论 Finder](https://docs.halo.run/developer-guide/theme/finder-apis/comment)、[Halo 2.27.2 评论公开字段](https://github.com/halo-dev/halo/blob/v2.27.2/application/src/main/java/run/halo/app/theme/finders/impl/CommentPublicQueryServiceImpl.java)。

### 搜索、评论与正文增强

#### 搜索与评论组件

Search 与 Comment 通过公开 CSS 变量适配。Comment 3.4.0 没有公开输入框 focus API；只聚焦主题评论区域，不穿透多层 Shadow DOM。

Search 1.8.0 的 `--halo-search-widget-primary-color` 同时控制选中结果背景、普通结果关键词和输入框焦点环；选中标题／关键词固定白色，摘要固定90%白色，没有独立选中颜色变量。在默认蓝色的深色模式下，白字与当前派生的 `#70aefb` 的对比度为2.30:1，摘要合成后为2.13:1；只换成 `#2563eb` 会使普通关键词在 `#293343` 上降为2.46:1。因此保留现有映射，不把单一状态达标当作修复。最小上游契约是独立的选中结果背景变量，让选中背景与关键词分开配置；还需独立的输入提示颜色变量，解决浅色状态中固定 `#9ca3af` 提示字与白底仅2.54:1的问题。所有普通文字以4.5:1为验证目标，不穿透私有 Shadow DOM 或复制内部样式。变量范围以 [Search 1.8.0 自定义样式](https://github.com/halo-dev/plugin-search-widget/blob/v1.8.0/README.md#自定义样式)及安装实物为准，旧的已过时变量不能视为仍有效的覆盖入口。

comment-next 1.1.1 的兼容入口同样把 `--halo-cw-primary-1-color` 映射到主色，提交按钮背景与选中排序文字共用该色。当前由 `--color-accent-solid-white` 提供适合固定白字的按钮背景，不直接使用对比度不足的亮色按钮底；同一背景色用于深色排序文字时仍可能对比度不足，不将提交按钮达标称为评论全状态达标。安装实物中的 `--comment-next-primary-color` 仍同时用于文字及多个白字按钮／计数背景，仅替换它不能同时解决这些角色；需要插件提供独立的实色控件背景与文字强调变量。本主题对配色继续使用公开变量。

Comment Next 1.1.1 的工具组外圈、表情面板外框和内部隔线共用 `--comment-next-border-subtle-color`。边框与搜索区使用少量强调色混合主题次级底色，分类区的强调色更浅。已安装版本的背景模糊未生效，主题通过颜色变量适配。1.1.1 的编辑器字号为 15px，独立于基础字号变量，且未暴露编辑器样式部件。主题只在启用 Comment Next 的评论挂载区为开放 Shadow DOM 添加触屏字号覆盖，限定其文本输入控件至少为 16px。文章、独立页和留言的评论随初始页面处理，瞬间在展开并挂载评论时处理。手动缩放与插件编辑、回复和提交由浏览器及插件继续负责。插件升级时复验输入字号、明暗及配色。[Comment Next 1.1.1 主题定制说明](https://github.com/acanyo/plugin-comment-next/blob/30546c2d4c7039fcfe9c46fe0eec2f455a42b861/README.md)

Comment Next 1.3.0 的加载器在组件出现后动态加入 `comment-next.css`。Swup 在同一文档内保留已加入的同源插件样式表，重新打开评论时继续应用主题变量映射。插件自行负责首次加载。[Comment Next 开发者适配](https://docs.xhhao.com/plugins/comment-next/integration#配色与暗色模式)

主题用自有 `.comment-body` 网格容器承载 `halo:comment`，同宽度刷新／历史返回只恢复此前测得的内容区最小高度，让插件挂载节点占据可见区域；通过 ResizeObserver 观察公开 comment-widget／comment-next 宿主，达到记忆高度时释放占位；评论区公开 click 事件（含键盘激活）也会释放，避免短分页残留旧高度。不依赖其内部 ID、私有 DOM、观察器或初始化 API。评论插件本身的资源加载、可见性触发与淡入不由主题重写，不能将预留区域误作已加载评论。

#### 正文图片与 LightGallery

文章、普通页及关于页正文区域均为 `#article-content`。阅读导航和正文图片入口共用同一判定。页头含 LightGallery 注入脚本时使用完整文档，正文交由插件按区域选择器处理。其他页面由主题绑定正文图片，首次打开时加载查看器。

主题仅接管普通 HTTP(S) 内容图片和恰好链接到 `src/currentSrc` 的原图链接，一篇主题正文与详情封面合组；瞬间按 `.moment-media` 的单条内容分组，不跨条目。LightGallery 命中当前路径时正文归插件，正文外的详情封面仍独立预览。多图复用主题缩略图栏的点击、键盘与局部滚动能力，内容预览不读取图库接口、不显示相册加载状态；图库的范围读取与失败恢复仍由图库负责。单图不安装底栏。保留原图链接降级，列表封面的导航用途不变。接管入口标记放大镜指针。

成功读取的原图尺寸仅在当前文档内按资源地址复用，重开不再重复测量或退回文字等待，并使用已加载的同一原图作为占位；不持久化图片内容，换地址或文档重建仍重新读取，失败撤销该成功记录。原图链接优先用于预览；存在 srcset／picture 候选时不复用 density-corrected naturalWidth／naturalHeight，由现有按资源测量路径获得真实像素尺寸；普通同 URL 图片继续复用实测尺寸，不根据缩略图宽度猜原图大小。排除明确导航图片链接、下载链接、SVG、表情／Lottie、小图、交互容器和自定义组件内部内容。追加由委托处理；模块失败转向原图，媒体失败保留访问入口，原生评论预览完全独立。留言墙仍使用现有单图 dialog，表情不生成预览按钮。

LightGallery 1.2.1 需要在插件设置中配置路径匹配和区域选择器；路径只匹配需要增强的文章／独立页永久链接，区域使用 `#article-content`，不扩大到图库。

#### 公式与 KMath

KMath 0.3.5 默认关闭客户端公式渲染；默认编辑器保存的公式 HTML 可直接展示，其他内容来源需使用插件支持的公式节点并开启客户端渲染，默认选择器为 `[math-inline],.katex-inline` 与 `[math-display],.katex-block`，不承诺解析任意 `$...$` 文本。

#### 代码块与 Shiki

主题为普通 `.prose pre > code` 提供本地 Highlight.js 11.12.0 常用语言高亮、复制和语言／行数／文档编码栏。按 `language-*`／`lang-*` 指定语言，不自动猜测；未标注或不支持的语言保留纯文本。结构与复制在主入口同步初始化，只有存在可增强且标注语言的代码块才动态加载着色模块；高亮失败保留复制、底栏及原文，主入口失败或无脚本仍保留基础代码。配色跟随 `data-color-scheme`，复制只包含原文，失败提示手动选择。目录在主入口直接扫描已有标题，无脚本提示仅在 noscript 中，空状态只在扫描完成后显示。

需要使用主题代码外观时，关闭 Shiki 的主题端渲染，使 Halo 输出普通 `pre > code`。主题不改变插件设置，不进入 `shiki-code`、已有高亮节点、`nohighlight`／`no-highlight`、Mermaid、math 或 Diagram／KaTeX 组件。其他客户端高亮器不要同时处理同一普通代码块。Mermaid 渲染仍由 Diagram 负责，主题不执行代码，也不提供 MDX／React 组件运行环境。内置包 `lib/common.js` 注册的36种语言（包括JavaScript／TypeScript、Markdown、HTML/XML、CSS、JSON、YAML、Bash、Python、Java、C/C++、SQL等），名称与别名见[官方语言表](https://github.com/highlightjs/highlight.js/blob/11.12.0/SUPPORTED_LANGUAGES.md)；未内置的语言不自动下载。高亮代码与 BSD-3-Clause 许可随包交付。

#### 图表与插件生命周期

Diagram 1.5.2 默认识别 `text-diagram[data-type=mermaid]`，其暗色选择器可配置为 `html[data-color-scheme=dark]`。与 Shiki 1.5.1 组合存在受正文处理顺序影响的脚本丢失问题：Diagram 前置脚本，Shiki 用 `Jsoup.parse(content)` 解析后仅返回 body，前置脚本可能被移入 head 后丢失。历史验证已复现该插件组合的图表未渲染问题；[Diagram #29](https://github.com/halo-sigs/plugin-text-diagram/issues/29) 记录了相同现象，当前组合不列为已通过。主题不补写插件私有初始化器。

Markdown 的 Mermaid 代码块还需在 Shiki 排除 `mermaid`，并让 Diagram 选择器匹配编辑器实际输出，相关配置讨论见 [Shiki #29](https://github.com/halo-sigs/plugin-shiki/issues/29)。这项配置解决代码块被接管的问题，不能修复上述脚本丢失。Shiki 1.5.1 本身不渲染图表。

Shiki 启用时的正文预处理及其 Web Component、KMath 注入脚本、Diagram 和 LightGallery 的初始化均由插件负责；关闭 Shiki 主题端渲染时，普通代码块使用上述主题增强。Diagram/LightGallery 依赖完整页面加载，KMath 没有统一动态 init，Shiki 的额外路径处理也不是通用局部生命周期。因此采用普通页面导航，瀑布流仅追加列表卡片，不为主题复制增强插件初始化器。

Diagram 的既有图表可能不会随即时明暗切换重绘；这是该插件基线的限制，主题不承诺重绘，可使用插件提供的固定图表配色。Feed 与 Sitemap 继续使用 /feed.xml、/rss.xml、/sitemap.xml 等原生能力，仅按可用性提供入口。

依据：[Search 公开接入](https://github.com/halo-dev/plugin-search-widget/blob/v1.8.0/README.md)、[Comment 公开接入](https://github.com/halo-dev/plugin-comment-widget/blob/v3.4.0/dev/theme-integration.md)、[Halo 插件集成](https://docs.halo.run/developer-guide/theme/plugin-integration)。

## 控制中心的数据边界

打开动态时才匿名查询公开文章、独立页和已启用的瞬间列表。候选为近期最多 30 篇公开文章、50 个独立页及瞬间列表首页；每类最多查询 8 个已有讨论的对象，每个读取最近 8 条顶层评论。来源暂时不可用时仍呈现其余成功结果。这里提供最近内容的发现入口，全量文章由归档承载。

全站动态以站点评论开关和组件可用性为准。单篇文章或独立页关闭评论只影响该目标，不屏蔽其他内容的讨论。当前页无法判断第三方组件是否可用时，从公开归档确认。

对 `api.halo.run` 组的公开评论列表请求使用完整的 `subjectRef`。在 `v1alpha1` 下，文章为 `content.halo.run/Post`，独立页为 `content.halo.run/SinglePage`，瞬间为 `moment.halo.run/Moment`。核对名称和类型，仅使用已审核且可见的评论；摘要为纯文本。普通页和关于页使用本页评论区，自定义模板需实际提供 `#comments`。启用 Comment Next 时使用其评论链接，其他评论组件定位公开讨论区。瞬间先展开对应线程；留言墙按独立页名称读取公开便签，与普通评论分开。

最近阅读仅针对可公开列出的已发布文章，当前浏览器保存最近 30 篇、章节、章内偏移与正文比例。收藏存储在独立列表中。禁用持久化时在当前文档内生效，账号信息不参与记录。
