import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { unzipSync } from "fflate";
import { parse } from "yaml";

export function isSemVer(value) {
  if (typeof value !== "string") return false;
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\dA-Za-z-]+(?:\.[\dA-Za-z-]+)*))?(?:\+([\dA-Za-z-]+(?:\.[\dA-Za-z-]+)*))?$/.exec(
      value,
    );
  return Boolean(match && !match[4]?.split(".").some((part) => /^0\d+$/.test(part)));
}

export function readTheme(source) {
  const theme = parse(source);
  const name = theme?.metadata?.name;
  const version = theme?.spec?.version;
  if (typeof name !== "string" || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(name)) {
    throw new Error("theme.yaml must contain a valid metadata.name");
  }
  if (!isSemVer(version)) throw new Error("theme.yaml spec.version must be a valid SemVer string");
  return { name, version };
}

function changelogSections(source) {
  const lines = source.split(/\r?\n/);
  const sections = [];
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].startsWith("## ")) continue;
    const match = /^## \[([^\]]+)\](?: - \d{4}-\d{2}-\d{2})?\s*$/.exec(lines[index]);
    if (!match || (match[1] !== "Unreleased" && !isSemVer(match[1]))) {
      throw new Error("CHANGELOG.md sections must use ## [Unreleased] or ## [SemVer] - YYYY-MM-DD");
    }
    if (sections.some((section) => section.version === match[1])) {
      throw new Error(`Duplicate CHANGELOG.md section: ${match[1]}`);
    }
    sections.push({ version: match[1], line: index });
  }
  if (sections[0]?.version !== "Unreleased") {
    throw new Error("CHANGELOG.md must start with an Unreleased section");
  }
  return sections.map((section, index) => ({
    version: section.version,
    body: lines
      .slice(section.line + 1, sections[index + 1]?.line)
      .join("\n")
      .trim(),
  }));
}

export function checkRelease(theme, changelog, tag) {
  const sections = changelogSections(changelog);
  if (tag === undefined) return;
  if (tag !== `v${theme.version}`) {
    throw new Error(`Release tag must equal v${theme.version}; received ${tag}`);
  }
  const notes = sections.find((section) => section.version === theme.version)?.body;
  const meaningful = notes
    ?.replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^#+.*$/gm, "")
    .trim();
  if (!meaningful) throw new Error(`CHANGELOG.md needs non-empty notes for ${theme.version}`);
  return notes;
}

export function checkPackage(bytes, theme) {
  const names = new Set();
  const files = unzipSync(bytes, {
    filter: ({ name }) => {
      const parts = name.split("/");
      if (
        name.startsWith("/") ||
        name.includes("\\") ||
        parts.some((part) => ["..", ".git", "node_modules", ".halo.local.json"].includes(part)) ||
        parts.some((part) => part.toUpperCase() === "PROJECT_DEFINITION.MD")
      ) {
        throw new Error(`Forbidden package entry: ${name}`);
      }
      const allowed =
        /^(?:templates\/|i18n\/|ui-plugin\/dist\/)/.test(name) ||
        /^(?:README\.md|LICENSE|[^/.]+\.ya?ml|screenshot\.(?:png|jpe?g|webp))$/.test(name);
      if (!allowed) throw new Error(`Unexpected package entry: ${name}`);
      if (names.has(name)) throw new Error(`Duplicate package entry: ${name}`);
      names.add(name);
      return name === "theme.yaml" || name === "ui-plugin/dist/ui-plugin.json";
    },
  });
  for (const name of [
    "theme.yaml",
    "LICENSE",
    "templates/index.html",
    "templates/layout.html",
    "ui-plugin/dist/ui-plugin.json",
  ]) {
    if (!names.has(name)) throw new Error(`Missing package entry: ${name}`);
  }
  const provider = JSON.parse(new TextDecoder().decode(files["ui-plugin/dist/ui-plugin.json"]));
  if (
    provider.format !== "esm" ||
    typeof provider.entry !== "string" ||
    !names.has(`ui-plugin/dist/${provider.entry.replace(/^\.\//, "")}`)
  ) {
    throw new Error("Missing Console UI provider entry in package");
  }
  if (
    typeof provider.style !== "string" ||
    !names.has(`ui-plugin/dist/${provider.style.replace(/^\.\//, "")}`)
  ) {
    throw new Error("Missing Console UI provider stylesheet in package");
  }
  const packaged = readTheme(new TextDecoder().decode(files["theme.yaml"]));
  if (packaged.name !== theme.name || packaged.version !== theme.version) {
    throw new Error("ZIP theme metadata does not match the source theme.yaml");
  }
  return names.size;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!["check", "package", "notes"].includes(command)) {
    throw new Error("Usage: release.mjs <check|package|notes> [--tag vVERSION] [--zip PATH]");
  }
  const { values } = parseArgs({
    args,
    options: { tag: { type: "string" }, zip: { type: "string" } },
  });
  if (values.zip && command !== "package")
    throw new Error("--zip is only valid for package checks");
  const tag =
    values.tag ??
    (process.env.GITHUB_EVENT_NAME === "release" ? process.env.GITHUB_REF_NAME : undefined);
  if ((command === "notes" || process.env.GITHUB_EVENT_NAME === "release") && !tag) {
    throw new Error("A release tag is required");
  }
  const theme = readTheme(await readFile("theme.yaml", "utf8"));
  const changelog = await readFile("CHANGELOG.md", "utf8");
  const notes = checkRelease(theme, changelog, tag);
  if (command === "notes") {
    process.stdout.write(`${notes}\n`);
    return;
  }
  if (command === "package") {
    const fileName = `${theme.name}-${theme.version}.zip`;
    const zipPath = values.zip ?? resolve("dist", fileName);
    if (basename(zipPath) !== fileName) throw new Error(`ZIP filename must be ${fileName}`);
    const count = checkPackage(await readFile(zipPath), theme);
    console.log(`Verified ${fileName}: ${count} entries, metadata and package boundaries`);
    return;
  }
  console.log(
    `Verified ${theme.name} ${theme.version}: ${tag ? "release" : "development"} metadata and changelog`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
