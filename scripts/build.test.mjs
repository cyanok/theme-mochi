import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { haloThemePlugin } from "@halo-dev/vite-plugin-halo-theme";

import { inlineIcons } from "./icons.ts";

await test("MingCute 构建内联保留 Thymeleaf 条件，未知图标阻止缺图产物", () => {
  const svg = inlineIcons('<svg th:if="${visible}" data-mingcute="search-line"></svg>');
  assert.match(svg, /th:if="\$\{visible\}"/);
  assert.match(svg, /<path/);
  assert.match(svg, /aria-hidden="true"/);
  assert.doesNotMatch(svg, /data-mingcute/);
  assert.doesNotMatch(
    inlineIcons('<svg data-mingcute="right-small-fill"></svg\n>'),
    /data-mingcute/,
  );
  assert.throws(() => inlineIcons('<svg data-mingcute="not-an-icon"></svg>'), /Unknown MingCute/);
});

const run = promisify(execFile);
const projectRoot = fileURLToPath(new URL("../", import.meta.url));

const inlineScriptCases = [
  '<script>if (1 < 2) console.log("comparison");</script>',
  '<script>const html = "<div>";</script>',
  '<script type="application/ld+json">{"description":"<div>JSON content"}</script>',
  '<script th:inline="javascript">const value = /*[[${site.title}]]*/ "<div>fallback";</script>',
  '<SCRIPT>const closingPrefix = "</scripture>";</ScRiPt >',
];

await test("内联脚本中的比较和 HTML 字符串保留原文及整页内容", () => {
  const plugin = haloThemePlugin();
  for (const script of [
    ...inlineScriptCases,
    "<script>const partial = '<include src=\"missing.html\" />';</script>",
    '<script><!-- const html = "<div>"; //--></script>',
    "<script></script><script>if (1 < 2) console.log(1);</script>",
  ]) {
    const html = `<html><head><title>BEFORE</title>${script}</head><body><p>AFTER</p></body></html>`;
    assert.equal(
      plugin.transformIndexHtml.handler(html, { filename: join(projectRoot, "src/index.html") }),
      html,
    );
  }
  assert.throws(
    () =>
      plugin.transformIndexHtml.handler("<script>if (1 < 2) console.log(1);", {
        filename: join(projectRoot, "src/index.html"),
      }),
    /Unclosed <script> tag/,
  );
});

await test("样式、文本域和标题中的特殊文本保留原文及相邻内容", () => {
  const plugin = haloThemePlugin();
  for (const content of [
    '<style>.probe::before { content: "<"; }</style>',
    '<style>.probe::after { content: "<include src=missing.html>"; }</style>',
    "<textarea>if (a < b) hello</textarea>",
    '<textarea><include src="missing.html" /> &amp; </textareax></textarea>',
    "<title>A < B &amp; C</title>",
    "<TEXTAREA></TeXtArEa ><TITLE>A < B</TiTlE >",
  ]) {
    const html = `<section>BEFORE${content}<p>AFTER</p></section>`;
    assert.equal(
      plugin.transformIndexHtml.handler(html, { filename: join(projectRoot, "src/index.html") }),
      html,
    );
  }
  for (const tag of ["style", "textarea", "title"]) {
    assert.throws(
      () =>
        plugin.transformIndexHtml.handler(`<${tag}>unclosed`, {
          filename: join(projectRoot, "src/index.html"),
        }),
      new RegExp(`Unclosed <${tag}> tag`),
    );
  }
});

await test("原生空元素保留相邻内容，并保持自闭合自定义标签兼容", () => {
  const plugin = haloThemePlugin();
  for (const tag of [
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
    "BR",
    'input type="search" name="q"',
    'img alt="a > b"',
    "br /",
    "halo:footer /",
  ]) {
    const html = `<section><p>BEFORE<${tag}>AFTER</p><aside>END</aside></section>`;
    assert.equal(
      plugin.transformIndexHtml.handler(html, { filename: join(projectRoot, "src/index.html") }),
      html,
    );
  }
});

await test("主题开发监听与构建错误检查", { timeout: 60_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "halo-theme-build-"));
  let child;
  let closed;
  t.after(async () => {
    if (child) {
      child.kill("SIGTERM");
      await closed;
    }
    await rm(directory, { recursive: true, force: true });
  });
  await mkdir(join(directory, "scripts"));
  for (const name of ["dev.mjs", "verify-build.mjs"]) {
    await cp(join(projectRoot, "scripts", name), join(directory, "scripts", name));
  }
  await symlink(join(projectRoot, "node_modules"), join(directory, "node_modules"), "junction");

  // 构建机制使用独立夹具；实际主题的源码和 public 由 pnpm build 验证。
  const fixtureFiles = {
    "package.json": '{"private":true,"type":"module"}\n',
    "theme.yaml": "metadata:\n  name: theme-build-test\nspec:\n  requires: '>=2.27.2'\n",
    "ui-plugin/vite.config.ts": await readFile(
      join(projectRoot, "ui-plugin/vite.config.ts"),
      "utf8",
    ),
    "ui-plugin/src/index.ts":
      'import "./settings.css";\nexport default { components: {}, probe: "initial" };\n',
    "ui-plugin/src/settings.css": ".mochi-settings-section { color: #123456; }\n",
    "vite.config.ts": `import config from ${JSON.stringify(join(projectRoot, "vite.config.ts").replaceAll("\\", "/"))};
import { mergeConfig } from "vite-plus";
export default mergeConfig(config, { envDir: import.meta.dirname, plugins: [] });
`,
    "src/index.html": '<include src="fixture.html"><p>BUILD_CONTENT</p></include>\n',
    "src/partials/fixture.html": `<!doctype html>
<html><head><title>Build fixture</title><slot name="head" /><script type="module" src="/assets/js/probe.ts"></script></head>
<body><section data-watch="initial"><slot /></section></body></html>
`,
    "src/layout.html": `<!doctype html>
<html th:fragment="html (head, content)"><head>
<th:block th:if="\${head != null}"><th:block th:replace="\${head}" /></th:block>
<script type="module" src="/assets/js/probe.ts"></script></head>
<body><section><th:block th:replace="\${content}" /></section><halo:footer /></body></html>
`,
    "src/modules/navigation.html": '<nav th:fragment="navigation">Fixture navigation</nav>\n',
    "src/assets/js/probe.ts":
      'import "../css/probe.css";\ndocument.documentElement.dataset.build = "fixture";\n',
    "src/assets/css/probe.css": "body { color: #333; }\n",
  };
  for (const [path, content] of Object.entries(fixtureFiles)) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  }

  const initialConfig = await readFile(join(directory, "vite.config.ts"), "utf8");
  await writeFile(join(directory, "vite.config.ts"), "export default ;\n");

  child = spawn(process.execPath, ["scripts/dev.mjs"], {
    cwd: directory,
    stdio: ["ignore", "pipe", "pipe"],
  });
  closed = once(child, "close");
  let output = "";
  child.stdout.on("data", (data) => (output += data));
  child.stderr.on("data", (data) => (output += data));

  const builds = () => output.match(/主题构建完成/g)?.length ?? 0;
  const failures = () => output.match(/主题构建失败/g)?.length ?? 0;
  const read = (path) => readFile(join(directory, path), "utf8");
  async function exists(path) {
    try {
      await access(join(directory, path));
      return true;
    } catch {
      return false;
    }
  }
  async function waitFor(predicate) {
    const deadline = Date.now() + 10_000;
    while (!(await predicate())) {
      assert.equal(child.exitCode, null, output);
      assert.ok(Date.now() < deadline, output.slice(-5000));
      await delay(50);
    }
  }
  async function change(action, predicate) {
    const previousBuilds = builds();
    await action();
    await waitFor(async () => builds() > previousBuilds && (await predicate()));
  }

  await t.test("启动时根配置解析失败后，原子替换配置即可恢复", async () => {
    await waitFor(() => failures() > 0);
    await writeFile(join(directory, "vite.config.ts.tmp"), initialConfig);
    await change(
      () => rename(join(directory, "vite.config.ts.tmp"), join(directory, "vite.config.ts")),
      () => exists("templates/index.html"),
    );
  });

  await t.test("片段修改以及嵌套页面增删自动生效", async () => {
    const layout = await read("src/partials/fixture.html");
    await change(
      () =>
        writeFile(
          join(directory, "src/partials/fixture.html"),
          layout.replace('data-watch="initial"', 'data-watch="updated"'),
        ),
      async () => (await read("templates/index.html")).includes('data-watch="updated"'),
    );

    await mkdir(join(directory, "src/error"));
    await change(
      () =>
        writeFile(
          join(directory, "src/error/404.html"),
          '<include src="fixture.html"><p>Nested page</p></include>',
        ),
      () => exists("templates/error/404.html"),
    );
    assert.match(await read("templates/error/404.html"), /data-watch="updated"/);
    await change(
      () => rm(join(directory, "src/error"), { recursive: true }),
      async () => !(await exists("templates/error/404.html")),
    );
    await change(
      () => writeFile(join(directory, "src/partials/fixture.html"), layout),
      async () => (await read("templates/index.html")).includes('data-watch="initial"'),
    );
  });

  await t.test("控制台源码变更重建入口，产物不会触发循环构建", async () => {
    const entry = async () => {
      const manifest = JSON.parse(await read("ui-plugin/dist/ui-plugin.json"));
      return read(`ui-plugin/dist/${manifest.entry}`);
    };
    assert.match(await entry(), /initial/);
    await change(
      () =>
        writeFile(
          join(directory, "ui-plugin/src/index.ts"),
          'import "./settings.css";\nexport default { probe: "updated" };\n',
        ),
      async () => (await entry()).includes("updated"),
    );
    const count = builds();
    await delay(400);
    assert.equal(builds(), count, output.slice(-3000));
  });

  await t.test("控制台样式内容变化更新清单哈希，未变内容复用缓存地址", async () => {
    const manifest = async () => JSON.parse(await read("ui-plugin/dist/ui-plugin.json"));
    const before = await manifest();
    assert.match(await read(`ui-plugin/dist/${before.style}`), /#123456/);
    const updatedStyle = ".mochi-settings-section { color: #654321; }\n";
    await change(
      () => writeFile(join(directory, "ui-plugin/src/settings.css"), updatedStyle),
      async () => (await manifest()).style !== before.style,
    );
    const after = await manifest();
    assert.match(await read(`ui-plugin/dist/${after.style}`), /#654321/);
    assert.equal(await exists(`ui-plugin/dist/${before.style}`), false);
    await change(
      () => writeFile(join(directory, "ui-plugin/src/settings.css"), updatedStyle),
      async () => (await manifest()).style === after.style,
    );
  });

  await t.test("public 首次创建、修改和重建目录自动生效", async () => {
    await mkdir(join(directory, "public"));
    await change(
      () => writeFile(join(directory, "public/probe.txt"), "first"),
      () => exists("templates/probe.txt"),
    );
    await change(
      () => writeFile(join(directory, "public/probe.txt"), "second"),
      async () => (await read("templates/probe.txt")) === "second",
    );
    await change(
      () => rm(join(directory, "public"), { recursive: true }),
      async () => !(await exists("templates/probe.txt")),
    );
    await mkdir(join(directory, "public"));
    await change(
      () => writeFile(join(directory, "public/probe.txt"), "recreated"),
      () => exists("templates/probe.txt"),
    );
    await change(
      () => writeFile(join(directory, "public/probe.txt"), "watched again"),
      async () => (await read("templates/probe.txt")) === "watched again",
    );
  });

  await t.test("页面可引用 public 中已有的模块资源，并监听资源修改", async () => {
    const index = await read("src/index.html");
    await mkdir(join(directory, "public/assets"));
    await change(
      async () => {
        await writeFile(
          join(directory, "public/assets/vendor.js"),
          'console.log("public-initial");\n',
        );
        await writeFile(
          join(directory, "src/index.html"),
          index.replace(
            "</include>",
            '<script type="module" src="/assets/vendor.js"></script></include>',
          ),
        );
      },
      async () =>
        (await read("templates/index.html")).includes("/assets/vendor.js") &&
        (await read("templates/assets/vendor.js")).includes("public-initial"),
    );
    await change(
      () =>
        writeFile(join(directory, "public/assets/vendor.js"), 'console.log("public-updated");\n'),
      async () => (await read("templates/assets/vendor.js")).includes("public-updated"),
    );
  });

  await t.test("主题 ID 修改会重新加载配置和资源基础路径", async () => {
    const theme = await read("theme.yaml");
    await change(
      () =>
        writeFile(
          join(directory, "theme.yaml"),
          theme.replace(/^(\s*name:).*$/m, "$1 theme-watch-test"),
        ),
      async () => (await read("templates/index.html")).includes("/themes/theme-watch-test/assets/"),
    );
  });

  await t.test("根目录环境变量新增和修改自动生效", async () => {
    const index = await read("src/index.html");
    await change(
      async () => {
        await writeFile(join(directory, ".env"), "VITE_THEME_BUILD_PROBE=initial\n");
        await writeFile(
          join(directory, "src/index.html"),
          index.replace(/<\/include>\s*$/, '<p data-env="%VITE_THEME_BUILD_PROBE%"></p></include>'),
        );
      },
      async () => (await read("templates/index.html")).includes('data-env="initial"'),
    );
    await change(
      () => writeFile(join(directory, ".env"), "VITE_THEME_BUILD_PROBE=updated\n"),
      async () => (await read("templates/index.html")).includes('data-env="updated"'),
    );
    await change(
      async () => {
        await writeFile(join(directory, "src/index.html"), index);
        await rm(join(directory, ".env"));
      },
      async () => !(await read("templates/index.html")).includes("data-env"),
    );
  });

  await t.test("构建过程中再次保存会串行补构建", async () => {
    const config = await read("vite.config.ts");
    const layout = await read("src/partials/fixture.html");
    const previousBuilds = builds();
    const logStart = output.length;
    await writeFile(
      join(directory, "vite.config.ts"),
      config.replace(
        "plugins: [",
        `plugins: [{
          name: "slow-build-test",
          async buildStart() {
            console.log("TEST_BUILD_START");
            await new Promise(resolve => setTimeout(resolve, 300));
          },
          closeBundle() { console.log("TEST_BUILD_END"); }
        },`,
      ),
    );
    await waitFor(() => output.slice(logStart).includes("TEST_BUILD_START"));
    await writeFile(
      join(directory, "src/partials/fixture.html"),
      layout.replace('data-watch="initial"', 'data-watch="during-build"'),
    );
    await waitFor(() => builds() >= previousBuilds + 2);
    assert.match(await read("templates/index.html"), /data-watch="during-build"/);
    const events = output.slice(logStart).match(/TEST_BUILD_(?:START|END)/g);
    assert.ok(events.length >= 4);
    events.forEach((event, index) => {
      assert.equal(event, index % 2 === 0 ? "TEST_BUILD_START" : "TEST_BUILD_END");
    });
    await change(
      () => writeFile(join(directory, "vite.config.ts"), config),
      () => exists("templates/index.html"),
    );
    await change(
      () => writeFile(join(directory, "src/partials/fixture.html"), layout),
      async () => (await read("templates/index.html")).includes('data-watch="initial"'),
    );
  });

  await t.test("src 移走后恢复仍能继续监听", async () => {
    const previousFailures = failures();
    await rename(join(directory, "src"), join(directory, "src-backup"));
    await waitFor(() => failures() > previousFailures);
    await change(
      () => rename(join(directory, "src-backup"), join(directory, "src")),
      () => exists("templates/index.html"),
    );
    const layout = await read("src/partials/fixture.html");
    await change(
      () =>
        writeFile(
          join(directory, "src/partials/fixture.html"),
          layout.replace('data-watch="initial"', 'data-watch="restored-src"'),
        ),
      async () => (await read("templates/index.html")).includes('data-watch="restored-src"'),
    );
    await change(
      () => writeFile(join(directory, "src/partials/fixture.html"), layout),
      async () => (await read("templates/index.html")).includes('data-watch="initial"'),
    );
  });

  await t.test("缺失和循环片段使构建失败，修正后无需重启", async () => {
    const index = await read("src/index.html");
    for (const replacement of ['<include src="missing.html" />', '<include src="/index.html" />']) {
      const previousFailures = failures();
      await writeFile(join(directory, "src/index.html"), replacement);
      await waitFor(() => failures() > previousFailures);
      assert.match(output, /Template compilation failed/);
      await change(
        () => writeFile(join(directory, "src/index.html"), index),
        async () => (await read("templates/index.html")).includes("BUILD_CONTENT"),
      );
    }
  });

  const compilerScript =
    '<script th:inline="javascript">if (1 < 2) { const html = "<slot />"; const title = /*[[${site.title}]]*/ "<div>fallback"; }</script>';
  const compilerBody =
    '<textarea>if (a < b) <include src="missing.html" /></textarea><!-- Example: <include src="layout.html"> --><p>BEFORE<br>AFTER</p><input type="search" name="q"><p>AFTER_TEXTAREA</p>';
  async function assertCompilerOutput() {
    const page = await read("templates/index.html");
    for (const expected of [
      "<html>",
      "<title>A < B &amp; C</title>",
      "<p>BUILD_CONTENT</p>",
      compilerScript,
      compilerBody,
      "<p>PARTIAL<br>AFTER</p>",
      "</body></html>",
    ])
      assert.ok(page.includes(expected), expected);
    // 页面与公共片段各有一个脚本，防止只保留其中一个插入位置。
    assert.equal(page.split(compilerScript).length - 1, 2);
    const style = page.match(/<style\b[^>]*>([\s\S]*?)<\/style>/)[1];
    assert.match(style, /content:\s*["']<include src=missing\.html>["']/);
  }
  await t.test("监听构建保留页面与片段中的空元素、脚本及特殊文本", async () => {
    const index = await read("src/index.html");
    const layout = await read("src/partials/fixture.html");
    await change(
      async () => {
        await writeFile(
          join(directory, "src/partials/fixture.html"),
          layout
            .replace("<title>Build fixture</title>", "<title>A < B &amp; C</title>")
            .replace("<slot />", compilerScript + "<p>PARTIAL<br>AFTER</p><slot />"),
        );
        await writeFile(
          join(directory, "src/index.html"),
          index
            .replace(
              "<p>",
              '<template name="head"><style>.probe::before { content: "<include src=missing.html>"; }</style>' +
                compilerScript +
                "</template><p>",
            )
            .replace("</include>", compilerBody + "</include>"),
        );
      },
      async () => (await read("templates/index.html")).includes("AFTER_TEXTAREA"),
    );
    await assertCompilerOutput();
  });

  // 停止监听后再验证产物，避免构建清空输出目录干扰故障注入。
  child.kill("SIGTERM");
  await closed;
  const verify = () => run(process.execPath, ["scripts/verify-build.mjs"], { cwd: directory });
  const build = () =>
    run(
      process.execPath,
      ["--input-type=module", "-e", 'import { build } from "vite-plus"; await build();'],
      { cwd: directory },
    );
  await t.test("单次构建与产物检查使用同一组补丁契约", async () => {
    await build();
    await assertCompilerOutput();
    await verify();
  });

  await t.test("入口保留相对路径、避免名称碰撞，并排除任意层级的构建片段", async () => {
    const pages = ["custom/card.html", "custom_card.html", "custom.html", "custom/index.html"];
    await rename(
      join(directory, "src/modules/navigation.html"),
      join(directory, "src/modules/nav-tree.html"),
    );
    await mkdir(join(directory, "src/custom/partials"), { recursive: true });
    for (const name of pages) {
      await writeFile(join(directory, "src", name), "<p>" + name + "</p>\n");
    }
    await writeFile(
      join(directory, "src/custom/component.html"),
      '<my-card><template shadowrootmode="open"><slot name="actions"></slot></template></my-card>\n',
    );
    await writeFile(join(directory, "src/custom/partials/card.html"), "<p>Private partial</p>\n");
    await build();
    await verify();
    for (const name of pages)
      assert.ok((await read("templates/" + name)).includes("<p>" + name + "</p>"), name);
    assert.match(await read("templates/custom/component.html"), /<slot name="actions"><\/slot>/);
    assert.equal(await exists("templates/modules/navigation.html"), false);
    assert.equal(await exists("templates/custom/partials/card.html"), false);
    // 普通页、运行时模块和必需布局分别验证，不能只检查固定入口列表。
    for (const name of ["modules/nav-tree.html", "custom/card.html", "layout.html"]) {
      const path = join(directory, "templates", name);
      await rename(path, path + ".backup");
      try {
        await assert.rejects(verify, /Missing build output: templates\//);
      } finally {
        await rename(path + ".backup", path);
      }
    }
  });

  await t.test("布局契约允许不同容器和判空写法，拒绝错误签名及缺失插入点", async () => {
    const path = join(directory, "templates/layout.html");
    const layout = await read("templates/layout.html");
    try {
      // 引号、空白、容器与合法插入写法不是契约；用一个等价模板代替逐项重跑。
      await writeFile(
        path,
        layout
          .replace('th:fragment="html (head, content)"', "th:fragment=' html ( head , content ) '")
          .replace('th:replace="${content}"', 'th:insert="${ content }"')
          .replace('th:if="${head != null}"', 'th:unless="${head == null}"')
          .replaceAll("section", "article"),
      );
      await verify();

      await writeFile(path, layout.replace('th:replace="${head}"', ""));
      await assert.rejects(verify, /missing head insertion/);
      await writeFile(path, layout.replace('th:replace="${content}"', ""));
      await assert.rejects(verify, /missing content insertion/);
      await writeFile(
        path,
        layout.replace('th:fragment="html (head, content)"', 'th:fragment="html(content, head)"'),
      );
      await assert.rejects(verify, /missing html\(head, content\) fragment/);
    } finally {
      await writeFile(path, layout);
    }
  });
  await t.test("产物检查拒绝缺失的已引用 JS 和 CSS", async () => {
    const index = await read("templates/index.html");
    const references = Array.from(
      index.matchAll(/\b(?:src|href)="\/themes\/[^/]+\/([^"]+\.(?:js|css))"/g),
      (match) => match[1],
    );
    assert.ok(references.some((path) => path.endsWith(".js")));
    assert.ok(references.some((path) => path.endsWith(".css")));
    for (const reference of new Set(references)) {
      const path = join(directory, "templates", reference);
      await rename(path, path + ".backup");
      try {
        await assert.rejects(verify, /Missing build output: templates\/assets\/.+referenced by/);
      } finally {
        await rename(path + ".backup", path);
      }
    }
  });
  await t.test("资源检查仅验证主题资产，跳过站点相对路径、外部和动态引用", async () => {
    await mkdir(join(directory, "templates/probe"));
    const path = join(directory, "templates/probe/resources.html");
    const layout = await read("templates/layout.html");
    const stylesheet = layout.match(/href="(\/themes\/[^/]+\/assets\/[^"]+\.css)"/)[1];
    try {
      await writeFile(
        path,
        `<link href="${stylesheet}?v=1&amp;mode=test#fragment" rel="stylesheet">
        <script src="https://cdn.example.invalid/example.js"></script>
        <iframe src="../about"></iframe>
        <img src="../images/site-owned.png">
        <img src="/site-owned/image.png">
        <img th:src="@{/assets/dynamic.png}">
        <img src="\${dynamicImage}">
        <img src="/themes/theme-watch-test/assets/prototype.png" th:src="\${dynamicImage}">
        <link href="/themes/theme-watch-test/assets/prototype.css" data-th-href="\${dynamicStylesheet}">
        <!-- <img src="/themes/theme-watch-test/assets/commented-out.png"> -->
        <img alt='Example src="/themes/theme-watch-test/assets/missing.png"'>
        <script>const example = '<img src="/themes/theme-watch-test/assets/missing.png">';</script>`,
      );
      await verify();
      await writeFile(path, '<script src="/themes/theme-watch-test/assets/missing.js"></script>');
      await assert.rejects(verify, /Missing build output: templates\/assets\/missing\.js/);
    } finally {
      await rm(join(directory, "templates/probe"), { recursive: true });
    }
  });
  // Mochi 要求共享布局及静态资源；不再测试通用骨架的无布局／无资源主题。

  await t.test("产物检查覆盖布局和新增的嵌套 HTML", async () => {
    await verify();
    const layout = await read("templates/layout.html");
    await writeFile(
      join(directory, "templates/layout.html"),
      layout + "<!-- Partial error: test -->",
    );
    await assert.rejects(verify, /template compilation error/);
    await writeFile(join(directory, "templates/layout.html"), layout);
    await mkdir(join(directory, "templates/error"), { recursive: true });
    await writeFile(join(directory, "templates/error/404.html"), '<include src="missing.html" />');
    await assert.rejects(verify, /unprocessed include tag/);
  });
});
