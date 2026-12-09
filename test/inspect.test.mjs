import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { checkCollisions, checkMeta, compareVersions, evaluatePlugin, inspectPlugin, scanCode } from "../scripts/lib/inspect.mjs";

const META = { version: "1.0.0", authors: [{ name: "A", github: "someone" }], tags: ["player"] };
const code = (props = "") => `definePlugin({ name: "GoodPlugin", description: "Does a good thing for testing", ${props} });`;

function folder(name, files) {
    const root = mkdtempSync(join(tmpdir(), "store-"));
    const dir = join(root, "plugins", name);
    mkdirSync(dir, { recursive: true });
    for (const [f, content] of Object.entries(files)) writeFileSync(join(dir, f), content);
    return { root, dir };
}

test("a good plugin has no errors and is described", () => {
    const { dir } = folder("GoodPlugin", {
        "plugin.js": code(`native: { start() {}, ping() {} }, patches: [{ find: "x", replacement: { match: /x/, replace: "y" } }], options: { a: { type: "boolean", default: true } }`),
        "plugin.json": JSON.stringify(META),
        "README.md": "# hi",
    });
    const r = inspectPlugin(dir, "GoodPlugin");
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.info.native, ["start", "ping"]);
    assert.equal(r.info.patches.length, 1);
    assert.deepEqual(r.info.options, ["a"]);
    assert.match(r.sha256, /^[0-9a-f]{64}$/);
});

test("the folder must match the plugin's name, which can't be a built-in's", () => {
    assert.ok(inspectPlugin(folder("Other", { "plugin.js": code(), "plugin.json": JSON.stringify(META) }).dir, "Other")
        .errors.some(e => e.includes("must match")));
    const builtin = `definePlugin({ name: "AdBlock", description: "Does a good thing for testing" });`;
    assert.ok(inspectPlugin(folder("AdBlock", { "plugin.js": builtin, "plugin.json": JSON.stringify(META) }).dir, "AdBlock")
        .errors.some(e => e.includes("built-in")));
});

test("top-level require fails, like it does in Medal's window", () => {
    assert.throws(() => evaluatePlugin(`const fs = require("fs"); definePlugin({});`), /require/);
});

test("requires exactly one definePlugin call", () => {
    assert.throws(() => evaluatePlugin(`// nothing`), /exactly once/);
    assert.throws(() => evaluatePlugin(code() + code()), /exactly once/);
});

test("a top level that never finishes is stopped", () => {
    assert.throws(() => evaluatePlugin(`while (true) {}`), /threw while loading/);
});

test("touching Medal's window at the top level doesn't crash the check", () => {
    const p = evaluatePlugin(`const x = document.querySelector("a").closest("b"); window.foo = 1; ${code()}`);
    assert.equal(p.name, "GoodPlugin");
});

test("syntax errors are reported", () => {
    assert.throws(() => evaluatePlugin(`definePlugin({`), /syntax error/);
});

test("plugin.json is checked", () => {
    assert.deepEqual(checkMeta(META), []);
    const bad = checkMeta({ version: "1.0", authors: [], tags: ["nope"], extra: 1 });
    assert.ok(bad.some(e => e.includes('"version"')));
    assert.ok(bad.some(e => e.includes('"authors"')));
    assert.ok(bad.some(e => e.includes('unknown field "extra"')));
});

test("minified code fails, and risky lines are flagged", () => {
    const long = "const a = 1;" + " ".repeat(1200) + "\n";
    const { dir } = folder("GoodPlugin", { "plugin.js": long + code(), "plugin.json": JSON.stringify(META) });
    assert.ok(inspectPlugin(dir, "GoodPlugin").errors.some(e => e.includes("minified")));
    const scan = scanCode(`fetch("https://example.com/x");\neval("1");\nrequire("child_process").exec("ls");`);
    assert.deepEqual(scan.flags.map(f => f.id).sort(), ["eval", "network", "process"]);
    assert.deepEqual(scan.hosts, ["example.com"]);
});

test("stray files and missing files are errors", () => {
    const { dir } = folder("GoodPlugin", { "plugin.js": code(), "evil.exe": "MZ" });
    const errors = inspectPlugin(dir, "GoodPlugin").errors;
    assert.ok(errors.some(e => e.includes("evil.exe")));
    assert.ok(errors.some(e => e.includes("plugin.json is missing")));
});

test("versions compare numerically", () => {
    assert.equal(compareVersions("1.10.0", "1.9.9"), 1);
    assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
    assert.deepEqual(checkCollisions(["Abc", "ABC"]).length, 1);
});

test("pull request mode: version bumps and authors", () => {
    const { root, dir } = folder("GoodPlugin", { "plugin.js": code(), "plugin.json": JSON.stringify(META), "README.md": "# hi" });
    cpSync(join(process.cwd(), "scripts"), join(root, "scripts"), { recursive: true });
    const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-qm", "base");
    git("checkout", "-qb", "change");
    writeFileSync(join(dir, "plugin.js"), code() + "\n// changed");
    git("commit", "-qam", "change");

    const validate = author => {
        try {
            execFileSync("node", ["scripts/validate.mjs", "--base", "main", "--author", author, "--out", "review"], { cwd: root, stdio: "pipe" });
            return 0;
        } catch (e) {
            return e.status;
        }
    };
    // no version bump, and a stranger
    assert.equal(validate("stranger"), 1);
    const review = readFileSync(join(root, "review", "comment.md"), "utf8");
    assert.match(review, /bump "version" above 1\.0\.0/);
    assert.match(review, /@stranger isn't an author/);
    assert.ok(JSON.parse(readFileSync(join(root, "review", "labels.json"), "utf8")).set.includes("checks: failed"));

    writeFileSync(join(dir, "plugin.json"), JSON.stringify({ ...META, version: "1.0.1" }));
    git("commit", "-qam", "bump");
    assert.equal(validate("someone"), 0);
    const labels = JSON.parse(readFileSync(join(root, "review", "labels.json"), "utf8"));
    assert.deepEqual(labels.set, ["type: plugin update"]);
    assert.equal(labels.needsTesting, "status: needs testing");
    rmSync(root, { recursive: true, force: true });
});
