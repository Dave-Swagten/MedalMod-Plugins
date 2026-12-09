// Reads one plugin folder (plugins/<Name>/) and says what it is and what's wrong with it.
// Used by validate.mjs on pull requests and by build.mjs before publishing the index.
//
// The plugin's code is run once in a node:vm context with stand-ins for Medal's window, the same way MedalMod's
// window runs it (without `require`), to read what it passes to definePlugin. node:vm is not a security boundary:
// CI runs this on pull_request, without secrets and with a read-only token, so that is fine there.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/** Built into MedalMod; a store plugin with one of these names would clash */
export const BUILTIN_NAMES = [
    "CoreAPI", "Settings", "Themes", "AdBlock", "NoTelemetry", "ClipFolderImport", "ArrowSeek", "OfflinePlayback",
    "BulkDownload", "LinuxPresence",
];

/** Tags a plugin may use; the store's filters show these */
export const TAGS = ["player", "library", "recording", "upload", "ui", "privacy", "social", "notifications", "utility", "linux", "windows", "fun"];

export const PLATFORMS = ["win32", "linux", "darwin"];

export const LIMITS = {
    /** plugin.js */
    codeBytes: 200 * 1024,
    /** Longer lines fail: the code must be readable, not minified */
    lineError: 1000,
    /** Longer lines are pointed out to the reviewer */
    lineWarn: 300,
    screenshotBytes: 1024 * 1024,
    descriptionMin: 10,
    descriptionMax: 160,
    changesMax: 500,
};

const NAME = /^[A-Z][A-Za-z0-9]{2,31}$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const SCREENSHOTS = ["screenshot.png", "screenshot.jpg", "screenshot.webp"];

/** Files a plugin folder may hold */
const ALLOWED_FILES = new Set(["plugin.js", "plugin.json", "README.md", ...SCREENSHOTS]);

/**
 * Code patterns a reviewer should look at closely. They don't fail the check: some plugins need them, but the
 * review comment lists every line that has one.
 */
const FLAGS = [
    { id: "eval", re: /\beval\s*\(|\bnew\s+Function\s*\(/, why: "runs code built from text" },
    { id: "remote-code", re: /import\s*\(\s*["'`]https?:|createElement\(\s*["'`]script["'`]\s*\)/, why: "loads code from the internet" },
    { id: "obfuscation", re: /\batob\s*\(|String\.fromCharCode\s*\(|\\x[0-9a-f]{2}\\x[0-9a-f]{2}\\x[0-9a-f]{2}/i, why: "decodes hidden text" },
    { id: "process", re: /\bchild_process\b|\bexec(?:Sync|File)?\s*\(|\bspawn(?:Sync)?\s*\(/, why: "starts programs" },
    { id: "credentials", re: /\bcookies?\b|localStorage|authKey|auth[_-]?token|\bsession\.defaultSession\b/i, why: "touches logins or stored data" },
    { id: "network", re: /\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(|\bnet\.request\b|\bhttps?\.(?:get|request)\s*\(/, why: "talks to the network" },
];

const sha256 = buf => createHash("sha256").update(buf).digest("hex");

export function parseVersion(v) {
    const m = VERSION.exec(String(v ?? ""));
    return m ? [+m[1], +m[2], +m[3]] : null;
}

/** -1, 0 or 1; both must be valid versions */
export function compareVersions(a, b) {
    const x = parseVersion(a), y = parseVersion(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
}

/** Does nothing, whatever is done to it: Medal's window, document and APIs while the plugin's top level runs */
function inert(name) {
    const fn = function () { };
    return new Proxy(fn, {
        get: (_, key) => key === Symbol.toPrimitive ? () => `[${name}]` : key === "then" ? undefined : inert(`${name}.${String(key)}`),
        apply: () => inert(`${name}()`),
        construct: () => inert(`new ${name}`),
        set: () => true,
        has: () => true,
    });
}

/**
 * Runs plugin.js like MedalMod's window does and returns what it gave definePlugin.
 * Throws with a message meant for the plugin's author.
 */
export function evaluatePlugin(code, file = "plugin.js") {
    const defined = [];
    const sandbox = {
        console: { log() { }, info() { }, warn() { }, error() { }, debug() { } },
        setTimeout: () => 0, clearTimeout() { }, setInterval: () => 0, clearInterval() { },
        queueMicrotask() { }, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Symbol, Map, Set, WeakMap, WeakSet,
        window: inert("window"), document: inert("document"), navigator: inert("navigator"), location: inert("location"),
        localStorage: inert("localStorage"), MedalMod: inert("MedalMod"), MedalModNative: inert("MedalModNative"),
        MedalIPC: inert("MedalIPC"), fetch: inert("fetch"), HTMLElement: class { }, KeyboardEvent: class { }, Event: class { },
        MutationObserver: class { observe() { } disconnect() { } },
    };
    sandbox.globalThis = sandbox;
    sandbox.__define = p => { defined.push(p); };
    let script;
    try {
        // `require` is undefined in Medal's window; native functions get it in Medal's main process
        script = new vm.Script(`(function (definePlugin, require) {\n${code}\n})(__define, undefined)`, { filename: file, lineOffset: -1 });
    } catch (e) {
        throw new Error(`${file} has a syntax error: ${e.message}`);
    }
    try {
        // the timeout stops a top level that never finishes
        script.runInNewContext(vm.createContext(sandbox), { timeout: 2000 });
    } catch (e) {
        if (e?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT") throw new Error(`${file} threw while loading: its top level didn't finish within 2 seconds`);
        throw new Error(`${file} threw while loading: ${e?.message ?? e}. Top-level code runs in Medal's window, which has no `
            + "`require`: call require() inside your native functions instead.");
    }
    if (defined.length !== 1) throw new Error(`${file} must call definePlugin({...}) exactly once (it called it ${defined.length} times)`);
    const plugin = defined[0];
    if (!plugin || typeof plugin !== "object") throw new Error(`${file} must pass an object to definePlugin`);
    return plugin;
}

/** What the store and the review comment say about a plugin's code */
export function describeCode(plugin) {
    const native = plugin.native && typeof plugin.native === "object" ? Object.keys(plugin.native) : [];
    return {
        name: plugin.name,
        description: plugin.description,
        platforms: Array.isArray(plugin.platforms) ? plugin.platforms : null,
        enabledByDefault: !!plugin.enabledByDefault,
        native,
        patches: Array.isArray(plugin.patches) ? plugin.patches.map(p => String(p?.find)) : [],
        options: plugin.options && typeof plugin.options === "object" ? Object.keys(plugin.options) : [],
        events: plugin.events && typeof plugin.events === "object" ? Object.keys(plugin.events) : [],
    };
}

/** Lines matching FLAGS, and over-long lines */
export function scanCode(code) {
    const flags = [];
    const longLines = [];
    code.split(/\r?\n/).forEach((line, i) => {
        if (line.length > LIMITS.lineWarn) longLines.push({ line: i + 1, length: line.length });
        for (const f of FLAGS) if (f.re.test(line)) flags.push({ id: f.id, why: f.why, line: i + 1, text: line.trim().slice(0, 160) });
    });
    // every domain the code mentions, for the reviewer
    const hosts = [...new Set([...code.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)].map(m => m[1].toLowerCase()))].sort();
    return { flags, longLines, hosts };
}

/** Checks plugin.json; returns error messages */
export function checkMeta(meta) {
    const errors = [];
    const known = new Set(["version", "authors", "tags", "minMedalMod", "changes"]);
    for (const key of Object.keys(meta)) if (!known.has(key)) errors.push(`plugin.json: unknown field "${key}"`);
    if (!parseVersion(meta.version)) errors.push(`plugin.json: "version" must look like "1.0.0" (got ${JSON.stringify(meta.version)})`);
    if (!Array.isArray(meta.authors) || !meta.authors.length) errors.push(`plugin.json: "authors" must list at least one author`);
    else meta.authors.forEach((a, i) => {
        if (!a || typeof a.name !== "string" || !a.name.trim()) errors.push(`plugin.json: authors[${i}] needs a "name"`);
        if (!a || typeof a.github !== "string" || !GITHUB_LOGIN.test(a.github)) errors.push(`plugin.json: authors[${i}] needs a "github" username`);
        for (const key of Object.keys(a ?? {})) if (key !== "name" && key !== "github") errors.push(`plugin.json: authors[${i}] has unknown field "${key}"`);
    });
    if (!Array.isArray(meta.tags) || !meta.tags.length || meta.tags.length > 4) errors.push(`plugin.json: "tags" must have 1 to 4 of: ${TAGS.join(", ")}`);
    else for (const t of meta.tags) if (!TAGS.includes(t)) errors.push(`plugin.json: unknown tag "${t}"; use ${TAGS.join(", ")}`);
    if (meta.minMedalMod !== undefined && !parseVersion(meta.minMedalMod)) errors.push(`plugin.json: "minMedalMod" must look like "0.11.0"`);
    if (meta.changes !== undefined && (typeof meta.changes !== "string" || meta.changes.length > LIMITS.changesMax)) {
        errors.push(`plugin.json: "changes" must be text of at most ${LIMITS.changesMax} characters`);
    }
    return errors;
}

/** Checks what definePlugin got; returns error messages */
export function checkCode(plugin, folder) {
    const errors = [];
    if (typeof plugin.name !== "string" || !NAME.test(plugin.name)) {
        errors.push(`name ${JSON.stringify(plugin.name)} must be PascalCase letters and digits, 3 to 32 long, like "PlayerTweaks"`);
    } else if (plugin.name !== folder) {
        errors.push(`the folder is called "${folder}" but the plugin is named "${plugin.name}"; they must match`);
    }
    if (BUILTIN_NAMES.some(n => n.toLowerCase() === String(plugin.name).toLowerCase())) errors.push(`"${plugin.name}" is a built-in MedalMod plugin`);
    const d = plugin.description;
    if (typeof d !== "string" || d.length < LIMITS.descriptionMin || d.length > LIMITS.descriptionMax) {
        errors.push(`description must be ${LIMITS.descriptionMin} to ${LIMITS.descriptionMax} characters`);
    }
    if (plugin.required) errors.push(`"required" is only for MedalMod's own plugins`);
    if (plugin.userPlugin !== undefined) errors.push(`don't set "userPlugin"; MedalMod sets it`);
    if (plugin.platforms !== undefined && (!Array.isArray(plugin.platforms) || !plugin.platforms.length || plugin.platforms.some(p => !PLATFORMS.includes(p)))) {
        errors.push(`"platforms" must list some of ${PLATFORMS.join(", ")}`);
    }
    if (plugin.patches !== undefined && !Array.isArray(plugin.patches)) errors.push(`"patches" must be an array`);
    if (plugin.native !== undefined && (typeof plugin.native !== "object" || !plugin.native)) errors.push(`"native" must be an object of functions`);
    return errors;
}

/**
 * Everything about one plugin folder. `errors` fail the check; `warnings` and `scan` are for the reviewer.
 * `info` is null when the code couldn't be read at all.
 */
export function inspectPlugin(dir, folder) {
    const errors = [];
    const warnings = [];
    for (const f of readdirSync(dir)) {
        if (!ALLOWED_FILES.has(f)) errors.push(`${f} doesn't belong in a plugin folder (allowed: ${[...ALLOWED_FILES].join(", ")})`);
    }

    let meta = null;
    const metaFile = join(dir, "plugin.json");
    if (!existsSync(metaFile)) errors.push("plugin.json is missing");
    else {
        try {
            meta = JSON.parse(readFileSync(metaFile, "utf8"));
            if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error("not an object");
            errors.push(...checkMeta(meta));
        } catch (e) {
            errors.push(`plugin.json isn't valid JSON: ${e.message}`);
            meta = null;
        }
    }

    let info = null, scan = null, code = null;
    const codeFile = join(dir, "plugin.js");
    if (!existsSync(codeFile)) errors.push("plugin.js is missing");
    else {
        const buf = readFileSync(codeFile);
        code = buf.toString("utf8");
        if (buf.length > LIMITS.codeBytes) errors.push(`plugin.js is ${Math.round(buf.length / 1024)} KB; the limit is ${LIMITS.codeBytes / 1024} KB`);
        if (code.includes("�")) errors.push("plugin.js must be UTF-8 text");
        scan = scanCode(code);
        const tooLong = scan.longLines.filter(l => l.length > LIMITS.lineError);
        if (tooLong.length) errors.push(`plugin.js has lines over ${LIMITS.lineError} characters (line ${tooLong.map(l => l.line).join(", ")}); commit readable code, not minified or bundled code`);
        else if (scan.longLines.length) warnings.push(`plugin.js has long lines (line ${scan.longLines.map(l => l.line).join(", ")})`);
        try {
            const plugin = evaluatePlugin(code);
            info = describeCode(plugin);
            errors.push(...checkCode(plugin, folder));
        } catch (e) {
            errors.push(e.message);
        }
    }

    if (!existsSync(join(dir, "README.md"))) warnings.push("no README.md: the store shows it as the plugin's page, so it's worth adding");
    const screenshots = SCREENSHOTS.filter(f => existsSync(join(dir, f)));
    if (screenshots.length > 1) errors.push(`use one screenshot, not ${screenshots.join(" and ")}`);
    for (const s of screenshots) {
        if (statSync(join(dir, s)).size > LIMITS.screenshotBytes) errors.push(`${s} is over ${LIMITS.screenshotBytes / 1024 / 1024} MB`);
    }
    if (info?.native.length) warnings.push(`runs native code on the user's PC (${info.native.join(", ")})`);
    if (info && meta?.tags?.includes("linux") && info.platforms && !info.platforms.includes("linux")) {
        errors.push(`tagged "linux" but its platforms don't include linux`);
    }

    return {
        folder,
        errors,
        warnings,
        meta,
        info,
        scan,
        sha256: code === null ? null : sha256(readFileSync(codeFile)),
        size: code === null ? 0 : statSync(codeFile).size,
        screenshot: screenshots[0] ?? null,
        readme: existsSync(join(dir, "README.md")),
    };
}

/** Every folder under plugins/ */
export function pluginFolders(root) {
    const dir = join(root, "plugins");
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
}

/** Problems across plugins: two with the same name in different case */
export function checkCollisions(names) {
    const seen = new Map();
    const errors = [];
    for (const n of names) {
        const key = n.toLowerCase();
        if (seen.has(key)) errors.push(`"${n}" and "${seen.get(key)}" differ only in case`);
        else seen.set(key, n);
    }
    return errors;
}
