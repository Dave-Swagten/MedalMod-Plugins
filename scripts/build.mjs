#!/usr/bin/env node
// Builds the store site into _site/: index.json (what MedalMod's Browse tab reads), each plugin's files, and the
// store's web page. Refuses to build if any plugin fails its checks, so a broken plugin is never published.
//
//   node scripts/build.mjs [--out _site]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { REPO_URL, SITE_URL } from "./config.mjs";
import { checkCollisions, inspectPlugin, pluginFolders } from "./lib/inspect.mjs";

/** Bumped when index.json changes in a way older MedalMod versions can't read */
export const INDEX_SCHEMA = 1;

const { values: args } = parseArgs({ options: { out: { type: "string", default: "_site" }, root: { type: "string", default: "." } } });
const root = resolve(args.root);
const out = resolve(args.out);

/** When the plugin's folder last changed, from git; now if git doesn't know */
function updated(folder) {
    try {
        const date = execFileSync("git", ["log", "-1", "--format=%cI", "--", `plugins/${folder}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
        if (date) return new Date(date).toISOString();
    } catch { }
    return new Date().toISOString();
}

const folders = pluginFolders(root);
const results = folders.map(f => inspectPlugin(join(root, "plugins", f), f));
const errors = [...checkCollisions(folders), ...results.flatMap(r => r.errors.map(e => `${r.folder}: ${e}`))];
if (errors.length) {
    console.error("Not building, these plugins have errors:\n" + errors.map(e => `  ${e}`).join("\n"));
    process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "plugins"), { recursive: true });

const plugins = results.map(r => {
    const dir = join(out, "plugins", r.folder);
    mkdirSync(dir, { recursive: true });
    for (const f of ["plugin.js", "plugin.json", "README.md", r.screenshot]) {
        if (f && existsSync(join(root, "plugins", r.folder, f))) cpSync(join(root, "plugins", r.folder, f), join(dir, f));
    }
    const base = `plugins/${r.folder}/`;
    return {
        name: r.info.name,
        description: r.info.description,
        version: r.meta.version,
        authors: r.meta.authors,
        tags: r.meta.tags,
        /** null: every system MedalMod runs on */
        platforms: r.info.platforms,
        minMedalMod: r.meta.minMedalMod ?? null,
        changes: r.meta.changes ?? null,
        /** Names of its native functions; any means it runs code on the user's PC */
        native: r.info.native,
        patches: r.info.patches.length,
        options: r.info.options.length,
        enabledByDefault: r.info.enabledByDefault,
        /** Relative to index.json */
        file: `${base}plugin.js`,
        sha256: r.sha256,
        size: r.size,
        readme: r.readme ? `${base}README.md` : null,
        screenshot: r.screenshot ? `${base}${r.screenshot}` : null,
        source: `${REPO_URL}/tree/main/plugins/${r.folder}`,
        updated: updated(r.folder),
    };
});

const index = { schema: INDEX_SCHEMA, url: SITE_URL, generated: new Date().toISOString(), plugins };
writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 2) + "\n");
cpSync(join(root, "site"), out, { recursive: true });
// GitHub Pages: serve files as they are
writeFileSync(join(out, ".nojekyll"), "");

console.log(`Built ${plugins.length} plugin${plugins.length === 1 ? "" : "s"} into ${out}`);
