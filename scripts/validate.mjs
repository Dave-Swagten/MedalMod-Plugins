#!/usr/bin/env node
// Checks the store's plugins.
//
//   node scripts/validate.mjs                 check every plugin; exits 1 on any error
//   node scripts/validate.mjs --base <ref> --author <login> --out <dir>
//                                             pull request mode: also checks that changed plugins bumped their version
//                                             and that the pull request's author is one of their authors, and writes
//                                             review/comment.md and review/labels.json for the review bot
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { BOT_LABELS, MAINTAINERS, NEEDS_TESTING, REPO_URL } from "./config.mjs";
import { checkCollisions, compareVersions, inspectPlugin, parseVersion, pluginFolders } from "./lib/inspect.mjs";

const { values: args } = parseArgs({
    options: {
        base: { type: "string" },
        author: { type: "string" },
        out: { type: "string" },
        head: { type: "string" },
        root: { type: "string", default: "." },
    },
});
const root = resolve(args.root);
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** plugin.json as it was on the base branch, or null if the plugin is new */
function baseMeta(folder) {
    try {
        return JSON.parse(git("show", `${args.base}:plugins/${folder}/plugin.json`));
    } catch {
        return null;
    }
}

const folders = pluginFolders(root);
const results = new Map(folders.map(f => [f, inspectPlugin(join(root, "plugins", f), f)]));
const globalErrors = checkCollisions(folders);

// ---------------------------------------------------------------------------------------------
// Which plugins this pull request touches

let changed = folders;
let removed = [];
let storeChanged = false;
if (args.base) {
    const files = git("diff", "--name-only", `${args.base}...HEAD`).split("\n").filter(Boolean);
    const touched = new Set(files.filter(f => f.startsWith("plugins/")).map(f => f.split("/")[1]));
    changed = folders.filter(f => touched.has(f));
    removed = [...touched].filter(f => !folders.includes(f));
    storeChanged = files.some(f => !f.startsWith("plugins/"));
}

const isMaintainer = !!args.author && MAINTAINERS.some(m => m.toLowerCase() === args.author.toLowerCase());
const hasAuthor = (meta, login) => !!meta?.authors?.some?.(a => String(a.github).toLowerCase() === login.toLowerCase());

for (const folder of changed) {
    const r = results.get(folder);
    if (!args.base) continue;
    const before = baseMeta(folder);
    r.isNew = !before;
    r.previousVersion = before?.version ?? null;
    if (before && r.meta && parseVersion(r.meta.version) && parseVersion(before.version) && compareVersions(r.meta.version, before.version) <= 0) {
        r.errors.push(`plugin.json: bump "version" above ${before.version}; MedalMod only offers an update when the version goes up`);
    }
    if (args.author && !isMaintainer) {
        // a new plugin must list whoever submits it; changing someone else's plugin needs them to be an author already
        const authors = before ?? r.meta;
        if (!hasAuthor(authors, args.author)) {
            r.errors.push(before
                ? `@${args.author} isn't an author of ${folder}; ask one of its authors (${before.authors.map(a => "@" + a.github).join(", ")}) to make this change or to add you`
                : `add yourself (@${args.author}) to "authors" in plugin.json`);
        }
    }
}
for (const folder of removed) {
    const before = baseMeta(folder);
    if (args.author && !isMaintainer && !hasAuthor(before, args.author)) {
        globalErrors.push(`only ${folder}'s authors can remove it`);
    }
}

const failed = globalErrors.length > 0 || changed.some(f => results.get(f).errors.length);

// ---------------------------------------------------------------------------------------------
// Terminal output

for (const folder of changed) {
    const r = results.get(folder);
    const head = `${r.errors.length ? "✗" : "✓"} ${folder}${r.meta?.version ? " " + r.meta.version : ""}`;
    console.log(head);
    for (const e of r.errors) console.log(`    error: ${e}`);
    for (const w of r.warnings) console.log(`    note: ${w}`);
}
for (const e of globalErrors) console.log(`✗ ${e}`);
if (!changed.length && !globalErrors.length) console.log(args.base ? "No plugins changed." : "No plugins yet.");

// ---------------------------------------------------------------------------------------------
// Review comment and labels

if (args.out) {
    const out = resolve(args.out);
    mkdirSync(out, { recursive: true });

    const labels = new Set();
    if (changed.some(f => results.get(f).isNew)) labels.add("type: new plugin");
    if (changed.some(f => !results.get(f).isNew)) labels.add("type: plugin update");
    if (removed.length) labels.add("type: plugin removal");
    if (storeChanged) labels.add("type: store");
    for (const f of changed) {
        const { info, scan } = results.get(f);
        if (info?.native.length) labels.add("risk: native code");
        if (info?.patches.length) labels.add("risk: patches");
        if (scan?.flags.length) labels.add("risk: flagged");
        if (info?.platforms?.includes("win32") && !info.platforms.includes("linux")) labels.add("platform: windows");
        if (info?.platforms?.includes("linux") && !info.platforms.includes("win32")) labels.add("platform: linux");
    }
    if (failed) labels.add("checks: failed");
    writeFileSync(join(out, "labels.json"), JSON.stringify({
        set: [...labels].filter(l => BOT_LABELS.includes(l)),
        managed: BOT_LABELS,
        needsTesting: changed.length || removed.length ? NEEDS_TESTING : null,
    }, null, 2));
    writeFileSync(join(out, "comment.md"), comment());
}

process.exit(failed ? 1 : 0);

function comment() {
    const link = (folder, line) => args.head ? `${REPO_URL}/blob/${args.head}/plugins/${folder}/plugin.js#L${line}` : null;
    const md = ["<!-- medalmod-store-review -->", "## Store check", ""];
    if (!changed.length && !removed.length) {
        md.push(storeChanged ? "This pull request changes the store itself, not any plugin." : "No plugins changed.");
    }
    for (const e of globalErrors) md.push(`- ❌ ${e}`);
    for (const f of removed) md.push(`- 🗑️ Removes **${f}**. Anyone who installed it keeps their copy, but it won't get updates.`);

    for (const folder of changed) {
        const r = results.get(folder);
        const { info, meta, scan } = r;
        const version = meta?.version ?? "?";
        const what = r.isNew ? "new plugin" : r.previousVersion ? `update from ${r.previousVersion}` : "";
        md.push("", `### ${r.errors.length ? "❌" : "✅"} ${folder} ${version}${what ? ` (${what})` : ""}`, "");
        if (info?.description) md.push(`> ${info.description}`, "");
        if (meta?.changes) md.push(`**Changes:** ${meta.changes}`, "");

        if (r.errors.length) {
            md.push("**Fix these before it can be merged:**", "", ...r.errors.map(e => `- ${e}`), "");
        }
        if (info) {
            const rows = [
                ["Authors", meta?.authors?.map?.(a => `${a.name} (@${a.github})`).join(", ") || "?"],
                ["Tags", meta?.tags?.join?.(", ") || "?"],
                ["Systems", info.platforms ? info.platforms.map(p => ({ win32: "Windows", linux: "Linux", darwin: "macOS" })[p] ?? p).join(", ") : "All"],
                ["On when installed", info.enabledByDefault ? "Yes (enabledByDefault)" : "No"],
                ["Native code", info.native.length ? `⚠️ Yes: \`${info.native.join("`, `")}\`` : "No"],
                ["Patches Medal's code", info.patches.length ? `${info.patches.length}: ${info.patches.map(p => `\`${p.slice(0, 60)}\``).join(", ")}` : "No"],
                ["Options", info.options.length ? info.options.map(o => `\`${o}\``).join(", ") : "None"],
                ["Medal events", info.events.length ? info.events.map(e => `\`${e}\``).join(", ") : "None"],
                ["Web addresses in the code", scan?.hosts.length ? scan.hosts.map(h => `\`${h}\``).join(", ") : "None"],
                ["Size", `${(r.size / 1024).toFixed(1)} KB`],
            ];
            md.push("| | |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${String(v).replace(/\|/g, "\\|")} |`), "");
        }
        if (scan?.flags.length) {
            md.push("<details open><summary><b>Lines to look at closely</b> (these don't fail the check)</summary>", "");
            for (const f of scan.flags.slice(0, 40)) {
                const at = link(folder, f.line);
                md.push(`- ${at ? `[line ${f.line}](${at})` : `line ${f.line}`}, ${f.why}: \`${f.text.replace(/`/g, "'")}\``);
            }
            if (scan.flags.length > 40) md.push(`- …and ${scan.flags.length - 40} more`);
            md.push("", "</details>", "");
        }
        if (r.warnings.length) md.push(...r.warnings.map(w => `- ℹ️ ${w}`), "");
    }

    if (changed.length) {
        md.push(
            "---",
            "**Before merging**, a maintainer installs this version in Medal, checks it does what it says on each system it supports, "
            + "and adds the `status: tested` label. Plugin changes can't merge without it.",
        );
    }
    return md.join("\n") + "\n";
}
