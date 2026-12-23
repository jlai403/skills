#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INSTALLED_AS = "scripts/check-comments.mjs";
const HOOK_LINE = `s="$(git rev-parse --show-toplevel)/${INSTALLED_AS}"; [ ! -f "$s" ] || "$(command -v bun || command -v node)" "$s" staged || exit 1`;
const COMMITTED_HOOKS = [".githooks/pre-commit", ".husky/pre-commit"];
const SHELL_SHEBANG = /^#!.*\b(sh|bash|zsh|dash)\b/;

const STRING = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/.source;
const REGEX_LITERAL = /(?<=[=(,:]\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\])+\//.source;
const commentMarker = (marker, ...literals) => new RegExp(`${[STRING, ...literals].join("|")}|(?<comment>${marker})`, "g");

const SYNTAXES = [
  { files: /(?<!\.d)\.(ts|tsx|js|jsx|mjs|cjs|svelte|astro)$/, marker: commentMarker(/(?<=^|[\s;,{})\]])\/[/*]|<!--|^\s*\*\//.source, REGEX_LITERAL) },
  { files: /\.(sh|bash|py)$/, marker: commentMarker(/(?<=^|[\s;])#/.source) },
];

const MARKER = /^(\/\/|\/\*|<!--|#)\s*(TODO\b|FIXME\b|HACK:\s*[^\s*-])/;
const DIRECTIVE = /^(\/\/\/ <reference|\/\/ @ts-|\/\*\s*[@#]__|(\/\/|\/\*|<!--)\s*(biome-ignore|svelte-ignore|eslint|prettier-ignore)|#!|#\s*(shellcheck|noqa|type:|pylint:|-\*-))/;
const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

function findComment(syntax, row) {
  for (const match of row.matchAll(syntax.marker)) {
    if (match.groups?.comment === undefined) continue;
    const comment = row.slice(match.index).trim();
    return MARKER.test(comment) || DIRECTIVE.test(comment) ? null : comment;
  }
  return null;
}

function findAddedComments(diff) {
  const found = [];
  let file = "";
  let line = 0;
  for (const row of diff.split("\n")) {
    if (row.startsWith("+++ ")) {
      file = row.slice(4).replace(/^b\//, "").replace(/\t$/, "");
      continue;
    }
    const hunk = HUNK_HEADER.exec(row);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (!row.startsWith("+")) continue;
    const syntax = SYNTAXES.find(({ files }) => files.test(file));
    const text = syntax ? findComment(syntax, row.slice(1)) : null;
    if (text) found.push({ file, line, text });
    line += 1;
  }
  return found;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).trimEnd();

const diffAgainst = (...target) => git("-c", "core.quotePath=false", "diff", "-U0", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", "--diff-filter=AMR", ...target);

function report(found) {
  if (found.length === 0) return 0;
  console.error("Comments found (only TODO, FIXME, HACK: <constraint> and tool directives are allowed):");
  for (const { file, line, text } of found) console.error(`  ${file}:${line}  ${text}`);
  console.error(`${found.length} found. Rename or restructure so the code reads without them.`);
  return 1;
}

function hookPath(root) {
  const committed = COMMITTED_HOOKS.map((hook) => join(root, hook)).find((hook) => existsSync(hook));
  return committed ?? resolve(git("rev-parse", "--git-path", "hooks/pre-commit"));
}

function addToHook(hook) {
  const current = existsSync(hook) ? readFileSync(hook, "utf8") : "#!/bin/sh\n";
  if (current.includes(INSTALLED_AS)) return true;
  const lines = current.split("\n");
  const hasShebang = lines[0].startsWith("#!");
  if (hasShebang && !SHELL_SHEBANG.test(lines[0])) return false;
  lines.splice(hasShebang ? 1 : 0, 0, HOOK_LINE);
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, lines.join("\n"));
  chmodSync(hook, 0o755);
  return true;
}

function install() {
  const root = git("rev-parse", "--show-toplevel");
  const source = fileURLToPath(import.meta.url);
  const target = join(root, INSTALLED_AS);
  mkdirSync(dirname(target), { recursive: true });
  if (!existsSync(target) || realpathSync(target) !== realpathSync(source)) copyFileSync(source, target);
  const hook = hookPath(root);
  if (!addToHook(hook)) {
    console.error(`${hook} is not a shell script. Add this check to it: ${INSTALLED_AS} staged`);
    return 1;
  }
  console.log(`Installed ${INSTALLED_AS} and added it to ${hook}. Commit the script.`);
  return 0;
}

const MODES = {
  lint: () => report(findAddedComments(diffAgainst(git("hash-object", "-t", "tree", "/dev/null")))),
  staged: () => report(findAddedComments(diffAgainst("--cached"))),
  install,
};

const mode = MODES[process.argv[2]];
if (mode) {
  process.exitCode = mode();
} else {
  console.error("Usage: check-comments.mjs lint | staged | install");
  process.exitCode = 2;
}
