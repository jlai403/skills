import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "../../no-comments/scripts/check-comments.mjs");

let repo;

const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
const write = (file, content) => {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), content);
};
const read = (file) => readFileSync(join(repo, file), "utf8");
const run = (mode, script = SCRIPT) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, mode], { cwd: repo, encoding: "utf8" });
  return { status, output: stdout + stderr };
};
const commit = (message) => spawnSync("git", ["commit", "-qm", message], { cwd: repo, encoding: "utf8" });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "check-comments-"));
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", ".git/hooks");
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("check-comments", () => {
  describe("rules", () => {
    test.each([
      ["a.ts", "const a = 1; // the answer"],
      ["a.ts", "/** What this does. */"],
      ["a.svelte", "<p>Hi</p> <!-- greeting -->"],
      ["a.sh", "cp a b # copy"],
      ["a.py", "total = 0  # reset"],
      ["a.ts", "// HACK:"],
    ])("rejects in %s: %s", (file, line) => {
      write(file, `${line}\n`);
      git("add", "-A");

      expect(run("staged").status).toBe(1);
    });

    test.each([
      ["a.ts", "// TODO: paginate"],
      ["a.ts", "const a = 1; // HACK: HubSpot rejects retired scopes"],
      ["a.ts", "const x = /* @__PURE__ */ make();"],
      ["a.ts", "const markers = split(/a|<!--|b/);"],
      ["a.ts", 'const url = "https://example.com";'],
      ["a.sh", "#!/bin/sh"],
      ["a.sh", 'echo "# heading" ${#items} $#'],
      ["a.py", "import os  # noqa: F401"],
      ["types.d.ts", "// generated"],
      ["notes.md", "<!-- note -->"],
    ])("allows in %s: %s", (file, line) => {
      write(file, `${line}\n`);
      git("add", "-A");

      expect(run("staged")).toEqual({ status: 0, output: "" });
    });
  });

  describe("staged", () => {
    test("reports only added lines, with file and line number", () => {
      write("src/a.ts", "// old\nconst a = 1;\n");
      git("add", "-A");
      commit("seed");
      write("src/a.ts", "// old\nconst a = 1;\n// new\n");
      git("add", "-A");

      const { output } = run("staged");

      expect(output).toContain("src/a.ts:3  // new");
      expect(output).not.toContain("// old");
    });

    test("checks lines changed in a renamed file", () => {
      const body = Array.from({ length: 20 }, (_, index) => `const value${index} = ${index};`).join("\n");
      write("a.ts", `${body}\n`);
      git("add", "-A");
      commit("seed");
      git("mv", "a.ts", "b.ts");
      write("b.ts", `${body}\n// added\n`);
      git("add", "-A");

      expect(run("staged").output).toContain("b.ts:21  // added");
    });
  });

  describe("lint", () => {
    test("reports comments in every tracked file, committed or not yet committed", () => {
      write("a.ts", "// committed\n");
      git("add", "-A");
      commit("seed");
      write("b.sh", "# staged\n");
      git("add", "-A");
      write("untracked.ts", "// untracked\n");

      const { status, output } = run("lint");

      expect(status).toBe(1);
      expect(output).toContain("a.ts:1  // committed");
      expect(output).toContain("b.sh:1  # staged");
      expect(output).not.toContain("untracked");
    });

    test("finds nothing in itself", () => {
      write("check-comments.mjs", readFileSync(SCRIPT, "utf8"));
      git("add", "-A");

      expect(run("lint")).toEqual({ status: 0, output: "" });
    });
  });

  describe("install", () => {
    test("copies the script and creates a pre-commit hook that blocks a comment", () => {
      expect(run("install").status).toBe(0);
      write("a.ts", "// nope\n");
      git("add", "-A");

      const blocked = commit("comment");

      expect(read("scripts/check-comments.mjs")).toBe(readFileSync(SCRIPT, "utf8"));
      expect(blocked.status).not.toBe(0);
      expect(blocked.stderr).toContain("a.ts:1  // nope");
    });

    test("keeps a committed hook's commands, checking before them, and only once", () => {
      write(".githooks/pre-commit", "#!/bin/sh\nexec true\n");

      run("install");
      run("install", join(repo, "scripts/check-comments.mjs"));

      const lines = read(".githooks/pre-commit").split("\n");
      expect(lines[0]).toBe("#!/bin/sh");
      expect(lines.filter((line) => line.includes("check-comments.mjs"))).toHaveLength(1);
      expect(lines.indexOf("exec true")).toBeGreaterThan(1);
      expect(existsSync(join(repo, ".git/hooks/pre-commit"))).toBe(false);
    });

    test("leaves a hook that is not a shell script alone", () => {
      write(".githooks/pre-commit", "#!/usr/bin/env python3\nprint('hi')\n");

      const { status, output } = run("install");

      expect(status).toBe(1);
      expect(output).toContain("check-comments.mjs");
      expect(read(".githooks/pre-commit")).toBe("#!/usr/bin/env python3\nprint('hi')\n");
    });
  });

  test("explains its modes when given none", () => {
    expect(run("").output).toContain("lint | staged | install");
  });
});
