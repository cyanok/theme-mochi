# Mochi 产品上下文

<!-- impeccable:product-schema 1 -->

## Platform

web

## 用户与目的

Mochi 是面向 Halo 社区个人博主的博客主题，不限定技术内容。访客的首要任务是发现内容、舒适阅读，再继续探索或参与讨论；个人展示为辅。

博主通过 Halo 管理内容、菜单、身份与主题设置。主题提供一致的桌面与移动浏览体验，让博主沿用已有内容工作流维护站点。

个人主页用于介绍作者，并以精选写作、瞬间、作品和照片引导探索；博客列表负责完整文章发现与分页。两者拥有独立入口，根路径始终是博客列表。

## 定位与设计原则

1. Mochi 以自身已实现的页面、组件和产品需求为设计依据。名称、Logo 与 Favicon 使用 Mochi 品牌；站点身份与内容来自博主配置。
2. 内容发现与阅读优先。装饰、动效和声音服务层级与操作反馈，不阻挡正文、导航或表单。
3. 新页面延续 Mochi 的排版、配色和组件语言；设计调整依据页面任务、可读性和实际使用结果判断。
4. 保留 Halo 原生内容、永久链接、认证、表单和可见性规则；主题配置服务展示行为，不替代内容后台或插件业务。
5. 采用普通页面导航与局部渐进增强。保留语义、可见焦点和可访问名称，响应减少动效偏好；无 JavaScript 时保留正文、原生链接、分页及基本信息。

## 工作依据

- 使用与配置：[用户指南](docs/public/USER_GUIDE.md)。功能范围与非目标：[项目规格](docs/public/PROJECT_SPEC.md)。
- 视觉与共享交互：[设计规范](docs/public/design/DESIGN_SPEC.md)；逐页结构：[页面规格](docs/public/design/PAGE_SPEC.md)。
- 数据、字段和插件条件：[集成契约](docs/public/development/INTEGRATION_CONTRACTS.md)。
- 开发与检查：[开发指南](docs/public/development/DEVELOPMENT.md)和[冒烟清单](docs/public/testing/HALO_SMOKE_TEST.md)。

本文件维护产品取舍，不重复记录接口、开发进度或验收结果。原则描述产品方向，实际支持与验证边界以对应文档为准。
