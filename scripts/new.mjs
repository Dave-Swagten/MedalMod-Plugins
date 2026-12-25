#!/usr/bin/env node
// Starts a new plugin from the template:  npm run new -- MyPlugin
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { BUILTIN_NAMES } from "./lib/inspect.mjs";

const name = process.argv[2];
if (!name || !/^[A-Z][A-Za-z0-9]{2,31}$/.test(name)) {
    console.error("Usage: npm run new -- MyPlugin   (PascalCase letters and digits, 3 to 32 long)");
    process.exit(1);
}
if (BUILTIN_NAMES.some(n => n.toLowerCase() === name.toLowerCase())) {
    console.error(`${name} is a built-in MedalMod plugin; pick another name`);
    process.exit(1);
}
const dir = join("plugins", name);
if (existsSync(dir)) {
    console.error(`${dir} already exists`);
    process.exit(1);
}

const git = key => { try { return execFileSync("git", ["config", key], { encoding: "utf8" }).trim(); } catch { return ""; } };

mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "plugin.js"), readFileSync("template/plugin.js", "utf8").replaceAll("__NAME__", name));
writeFileSync(join(dir, "plugin.json"), JSON.stringify({
    version: "1.0.0",
    authors: [{ name: git("user.name") || "Your name", github: "your-github-username" }],
    tags: ["utility"],
    changes: "First version.",
}, null, 4) + "\n");
writeFileSync(join(dir, "README.md"), `# ${name}\n\nWhat it does, how to use it, and what each setting does.\n`);

console.log(`Created ${dir}/. Next:
  1. Write your plugin in ${dir}/plugin.js and fill in ${dir}/plugin.json (your GitHub username!)
  2. Copy plugin.js into MedalMod's plugins folder as ${name}.js and try it
     (restart Medal first if it has patches or native code)
  3. npm run check
  4. Open a pull request`);
