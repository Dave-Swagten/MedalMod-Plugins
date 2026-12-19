// ClipNameTemplater: gives new Medal clips a real title before Medal creates them.
//
// On Linux, medaltv-linux's recorder sends "contentCreate" over Medal's local JSON-RPC WebSocket. Medal uses
// metadata.title for the clip's cloud record, so a title set afterwards is too late for auto-uploaded clips. The
// native hook below rewrites that message in Medal's main process, before Medal inserts the clip.
//
// On other paths (and as a safety net), the window renames newly created local clips that are still Untitled.

const PLUGIN = "ClipNameTemplater";
const HOOKS = "__medalModContentCreateHooks";
const TOKEN = /\{([a-zA-Z_]+)\}/g;
const MAX_TITLE = 200;
const SCREEN_RECORDING = "1b7CpvXVSuB";

function pad(n) {
    return String(n).padStart(2, "0");
}

function localDate(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(d, format) {
    const pattern = String(format ?? "").trim() || "YYYY-MM-DD";
    const names = (options) => new Intl.DateTimeFormat(undefined, options).format(d);
    return pattern.replace(
        /\[([^\]]*)\]|YYYY|yyyy|YY|yy|MMMM|MMM|MM|M|dddd|ddd|DD|dd|D|d|EEEE|EEE/g,
        (whole, literal) => {
            if (literal !== undefined) return literal;
            switch (whole) {
                case "YYYY": case "yyyy": return String(d.getFullYear());
                case "YY": case "yy": return pad(d.getFullYear() % 100);
                case "MMMM": return names({ month: "long" });
                case "MMM": return names({ month: "short" });
                case "MM": return pad(d.getMonth() + 1);
                case "M": return String(d.getMonth() + 1);
                case "dddd": case "EEEE": return names({ weekday: "long" });
                case "ddd": case "EEE": return names({ weekday: "short" });
                case "DD": case "dd": return pad(d.getDate());
                case "D": case "d": return String(d.getDate());
                default: return whole;
            }
        },
    );
}

function formatTime(d, format) {
    const pattern = String(format ?? "").trim() || "HH-mm-ss";
    const hours = d.getHours();
    const hour12 = hours % 12 || 12;
    const meridiem = hours < 12 ? "AM" : "PM";
    return pattern.replace(
        /\[([^\]]*)\]|AM\/PM|HH|H|hh|h|mm|m|ss|s|tt|TT|A|a/g,
        (whole, literal) => {
            if (literal !== undefined) return literal;
            switch (whole) {
                case "HH": return pad(hours);
                case "H": return String(hours);
                case "hh": return pad(hour12);
                case "h": return String(hour12);
                case "mm": return pad(d.getMinutes());
                case "m": return String(d.getMinutes());
                case "ss": return pad(d.getSeconds());
                case "s": return String(d.getSeconds());
                case "AM/PM": case "tt": case "A": return meridiem;
                case "TT": case "a": return meridiem.toLowerCase();
                default: return whole;
            }
        },
    );
}

function formatDateTime(d) {
    return `${localDate(d)} ${formatTime(d, "HH:mm:ss")}`;
}

function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function renderTemplate(template, vars) {
    return String(template ?? "")
        .replace(/\{\{/g, "\u0000L")
        .replace(/\}\}/g, "\u0000R")
        .replace(TOKEN, (whole, name) => {
            const key = String(name).toLowerCase();
            return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key] ?? "") : whole;
        })
        .replace(/\u0000L/g, "{")
        .replace(/\u0000R/g, "}");
}

function cleanTitle(value) {
    let text = String(value ?? "")
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (text.length > MAX_TITLE) text = `${text.slice(0, MAX_TITLE - 1).trimEnd()}…`;
    return text;
}

function prettifyProcess(name) {
    const base = String(name ?? "").split(/[\\/]/).pop().replace(/\.exe$/i, "").replace(/[-_]+/g, " ").trim();
    return base ? base[0].toUpperCase() + base.slice(1) : "";
}

function isEnabled(settingsFile, name) {
    try {
        const fs = require("fs");
        const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
        return settings.plugins?.[name]?.enabled !== false;
    } catch {
        return true;
    }
}

function installHooks() {
    const registry = globalThis[HOOKS] ??= {
        observers: [],
        transformers: [],
        patched: false,
        chain: Promise.resolve(),
    };
    const register = (list, name, fn) => {
        const found = list.find(entry => entry.name === name);
        if (found) found.fn = fn;
        else list.push({ name, fn });
    };
    const api = {
        observe: (name, fn) => register(registry.observers, name, fn),
        transform: (name, fn) => register(registry.transformers, name, fn),
    };
    if (registry.patched) return api;
    const proto = globalThis.WebSocket?.prototype;
    if (!proto?.send) return api;
    const original = proto.send;
    proto.send = function (data) {
        let message = null;
        if (typeof data === "string") {
            try { message = JSON.parse(data); } catch { message = null; }
        }
        if (!message || typeof message !== "object") return original.call(this, data);
        for (const hook of registry.observers) {
            try { hook.fn(message); } catch (e) { console.warn(`[${PLUGIN}] observer:`, e?.message ?? e); }
        }
        if (message.method !== "contentCreate" || !message.params) return original.call(this, data);
        const socket = this;
        const fallback = data;
        registry.chain = registry.chain.then(async () => {
            let current = message;
            for (const hook of registry.transformers) {
                try {
                    const next = await hook.fn(current, socket);
                    if (next && typeof next === "object") current = next;
                } catch (e) {
                    console.warn(`[${PLUGIN}] transformer:`, e?.message ?? e);
                }
            }
            original.call(socket, JSON.stringify(current));
        }).catch((e) => {
            console.warn(`[${PLUGIN}] send chain:`, e?.message ?? e);
            try { original.call(socket, fallback); } catch { /* Medal is going away */ }
        });
        return undefined;
    };
    registry.patched = true;
    return api;
}

function readUser(state, fs) {
    const now = Date.now();
    if (state.user && now - state.userAt < 30000) return state.user;
    try {
        const file = require("path").join(state.medalDir, "store", "user.json");
        const user = JSON.parse(fs.readFileSync(file, "utf8"));
        state.user = {
            name: String(user.displayName || user.userName || "Player"),
            id: String(user.userId || ""),
        };
    } catch {
        state.user = { name: "Player", id: "" };
    }
    state.userAt = now;
    return state.user;
}

function readRecordingMode(state, fs) {
    const now = Date.now();
    if (state.mode && now - state.modeAt < 5000) return state.mode;
    try {
        const file = require("path").join(state.configDir, "medaltv-linux", "recorder.json");
        const options = JSON.parse(fs.readFileSync(file, "utf8"));
        state.mode = options.recordDesktop === false ? "Game" : "Desktop";
    } catch {
        state.mode = "Desktop";
    }
    state.modeAt = now;
    return state.mode;
}

function readCounter(state, fs) {
    try {
        const file = require("path").join(state.dataDir, "counter.json");
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        if (data && typeof data.key === "string" && Number.isFinite(data.n)) return { key: data.key, n: data.n };
    } catch { /* first run */ }
    return { key: "", n: 0 };
}

function nextCounter(state, scope, fields, fs) {
    if (!scope || scope === "none") return "";
    let key;
    if (scope === "day") key = `day:${localDate(new Date(fields.createdAt))}`;
    else if (scope === "game") key = `game:${fields.gameName || "Desktop"}`;
    else key = `session:${fields.sessionStart || fields.createdAt}`;
    if (state.counter.key !== key) state.counter = { key, n: 0 };
    state.counter.n += 1;
    try {
        fs.mkdirSync(state.dataDir, { recursive: true });
        fs.writeFileSync(require("path").join(state.dataDir, "counter.json"), JSON.stringify(state.counter));
    } catch { /* the name still works this time */ }
    return String(state.counter.n).padStart(3, "0");
}

function probeVideo(file, execFile) {
    return new Promise((resolve) => {
        execFile("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
            "-of", "json", file], { timeout: 8000 }, (err, stdout) => {
            if (err) return resolve({ width: 0, height: 0 });
            try {
                const stream = JSON.parse(stdout).streams?.[0] ?? {};
                resolve({ width: Number(stream.width) || 0, height: Number(stream.height) || 0 });
            } catch {
                resolve({ width: 0, height: 0 });
            }
        });
    });
}

function resolveGameName(state, params, settings) {
    const id = String(params.gameCategoryId ?? "");
    const cached = state.gameNames.get(id) ?? (state.game?.id === id ? state.game.name : "");
    if (cached) return cached;
    if (id === SCREEN_RECORDING) return settings.unknownGame || "Desktop";
    return prettifyProcess(params.processName) || settings.unknownGame || "Desktop";
}

function resolveSessionStart(state, fields) {
    return state.game?.start ?? state.lastGameStart ?? fields.createdAt;
}

function formatTitle(native, state, fields, preview) {
    const settings = native.settings;
    const fs = require("fs");
    const created = new Date(Number(fields.createdAt) || Date.now());
    const sessionStart = Number(fields.sessionStart) || Number(fields.createdAt) || Date.now();
    const user = readUser(state, fs);
    const width = Number(fields.width) || 0;
    const height = Number(fields.height) || 0;
    const vars = {
        game_name: fields.gameName || settings.unknownGame || "Desktop",
        game_id: String(fields.gameId ?? ""),
        clip_id: String(fields.clipId ?? ""),
        clip_length: formatDuration(fields.clipLength),
        resolution: width && height ? `${width}x${height}` : "",
        process_name: prettifyProcess(fields.processName),
        recording_mode: fields.recordingMode || readRecordingMode(state, fs),
        subgame_id: String(fields.subgameId ?? ""),
        account_nickname: user.name,
        account_id: user.id,
        session_start_time: formatTime(new Date(sessionStart), settings.timeFormat),
        session_start_datetime: formatDateTime(new Date(sessionStart)),
        date: formatDate(created, settings.dateFormat),
        time: formatTime(created, settings.timeFormat),
        date_iso: localDate(created),
        datetime_iso: created.toISOString(),
        weekday: new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(created),
        month: new Intl.DateTimeFormat(undefined, { month: "long" }).format(created),
        year: String(created.getFullYear()),
        month_num: pad(created.getMonth() + 1),
        day: pad(created.getDate()),
        hour: pad(created.getHours()),
        minute: pad(created.getMinutes()),
        second: pad(created.getSeconds()),
        timestamp: String(created.getTime()),
        timestamp_s: String(Math.floor(created.getTime() / 1000)),
        counter: preview ? "" : nextCounter(state, settings.counterScope, { ...fields, sessionStart }, fs),
    };
    return cleanTitle(renderTemplate(settings.template, vars));
}

function applyTitle(native, state, message) {
    const params = message.params;
    const metadata = params.metadata ?? {};
    if (String(metadata.title ?? "").trim()) return message;
    if (params.clipType === "session" && !native.settings.sessionClips) return message;
    if (params.imageLocation && !native.settings.screenshots) return message;
    const createdAt = Number(params.createdAt) || Date.now();
    const fields = {
        gameName: resolveGameName(state, params, native.settings),
        gameId: params.gameCategoryId,
        clipId: params.uuid,
        createdAt,
        clipLength: metadata.clipDurationSec ?? metadata.clipDuration,
        processName: params.processName,
        subgameId: metadata.eventobj?.data?.subgameId,
        width: 0,
        height: 0,
        sessionStart: 0,
        recordingMode: readRecordingMode(state, require("fs")),
    };
    fields.sessionStart = resolveSessionStart(state, fields);
    const needsSize = /\{(resolution|width|height)\}/i.test(String(native.settings.template ?? ""));
    const finish = (width, height) => {
        fields.width = width;
        fields.height = height;
        const title = formatTitle(native, state, fields, false);
        if (!title) return message;
        message.params.metadata = { ...metadata, title };
        // Medal inserts the local title from the top-level field; the remote content uses metadata.title.
        message.params.title = title;
        return message;
    };
    if (!needsSize || !params.clipLocation) return finish(0, 0);
    const { execFile } = require("child_process");
    return probeVideo(params.clipLocation, execFile).then(info => finish(info.width, info.height));
}

function serializeClip(clip, sessionStart) {
    const md = clip.metadata ?? {};
    const remote = md.remoteContent ?? {};
    return {
        gameName: remote.category?.categoryName ?? "",
        gameId: clip.category_id ?? "",
        clipId: clip.local_content_id ?? "",
        createdAt: clip.created_at ? clip.created_at * 1000 : Number(md.createdAt) || 0,
        clipLength: md.clipDuration ?? md.clipDurationSec ?? 0,
        processName: md.processName ?? md.recorder?.processName ?? clip.processName ?? "",
        subgameId: md.subgameId ?? remote.subgame?.id ?? md.eventobj?.data?.subgameId ?? "",
        width: md.width ?? remote.width ?? 0,
        height: md.height ?? remote.height ?? 0,
        sessionStart: sessionStart || 0,
    };
}

function isUntitled(title) {
    const text = String(title ?? "").trim();
    return !text || text === "Untitled";
}

async function renameClip(plugin, id) {
    const clip = await MedalMod.clips.get(id).catch(() => null);
    if (!clip) return;
    if (!isUntitled(clip.metadata?.title)) return;
    const remoteGame = clip.category_id === SCREEN_RECORDING
        ? ""
        : clip.metadata?.remoteContent?.category?.categoryName
            ?? await MedalMod.clips.gameName(clip).catch(() => null)
            ?? "";
    const gameName = remoteGame || plugin.settings.unknownGame || "Desktop";
    if (!gameName && !clip.metadata?.processName && !clip.video_path) return;
    const fields = serializeClip(clip, plugin._sessionStart);
    fields.gameName = gameName;
    const title = await plugin.native.format(fields).catch(() => "");
    if (!title || !isUntitled((await MedalMod.clips.get(id).catch(() => null))?.metadata?.title)) return;
    await MedalMod.clips.update(id, { title }).catch(() => {});
}

function handleChanged(plugin, payload) {
    const ids = [...new Set([...(payload?.created ?? []), ...(payload?.updated ?? [])])];
    for (const id of ids) {
        if (plugin._seen.has(id)) continue;
        plugin._seen.add(id);
        renameClip(plugin, id).finally(() => setTimeout(() => plugin._seen.delete(id), 5000));
    }
}

function installScrollCss() {
    const id = "medalmod-plugin-settings-scroll";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = [
        'div[class*="divide-y"][class*="bg-third-layer"]:has(#medalmod-option-ClipNameTemplater-template){',
        "max-height:min(62vh,560px)!important;",
        "overflow-y:auto!important;",
        "overscroll-behavior:contain;",
        "scrollbar-gutter:stable;",
        "}",
    ].join("");
    (document.head ?? document.documentElement)?.appendChild(style);
}

definePlugin({
    name: PLUGIN,
    description: "Names new clips from a template instead of leaving them Untitled",
    platforms: ["linux"],
    options: {
        template: {
            type: "string",
            label: "Clip name template",
            description: "Tokens: {game_name}, {date}, {time}, {account_nickname}, {session_start_time}",
            default: "{game_name} - {date} {time}",
            placeholder: "{game_name} - {date} {time}",
        },
        unknownGame: {
            type: "string",
            label: "Name when no game is detected",
            description: "Used when Medal has no game",
            default: "Desktop",
        },
        dateFormat: {
            type: "string",
            label: "{date} format",
            description: "{date_ISO} is always YYYY-MM-DD. Tokens: yyyy, yy, MMMM, MMM, MM, M, dddd, ddd, EEEE, EEE, dd, d; [text] literal",
            placeholder: "dd.MM.yyyy",
            default: "YYYY-MM-DD",
        },
        timeFormat: {
            type: "string",
            label: "{time} format",
            description: "How {time} is written. Tokens: HH, H, hh, h, mm, m, ss, s, tt, A, a; [text] literal",
            placeholder: "HH:mm:ss",
            default: "HH-mm-ss",
        },
        counterScope: {
            type: "select",
            label: "{counter} sequence",
            description: "How {counter} token counts clips; Off leaves {counter} empty",
            choices: [
                { value: "none", label: "Off" },
                { value: "day", label: "Per day" },
                { value: "game", label: "Per game" },
                { value: "session", label: "Per session" },
            ],
            default: "none",
        },
        screenshots: {
            type: "boolean",
            label: "Also name screenshots",
            description: "Name Medal screenshots using template",
            default: false,
        },
        sessionClips: {
            type: "boolean",
            label: "Also name session recordings",
            description: "Name Medal session recordings using template",
            default: false,
        },
    },
    events: {
        gameStarted(payload) {
            this._session = {
                id: String(payload?.categoryId ?? ""),
                name: String(payload?.categoryName ?? ""),
                start: Date.now(),
            };
            this._sessionStart = this._session.start;
        },
        gameStopped() {
            this._session = null;
        },
        contentChanged(payload) {
            handleChanged(this, payload);
        },
    },
    start() {
        this._seen = new Set();
        this._session = null;
        this._sessionStart = 0;
        clearTimeout(this._scrollTimer);
        installScrollCss();
        this._scrollTimer = setTimeout(installScrollCss, 1000);
    },
    stop() {
        clearTimeout(this._scrollTimer);
        this._scrollTimer = null;
        document.getElementById("medalmod-plugin-settings-scroll")?.remove();
        this._seen?.clear();
        this._seen = null;
    },
    native: {
        start() {
            const fs = require("fs");
            const path = require("path");
            const { app } = require("electron");
            const configDir = app.getPath("appData");
            const state = {
                startedAt: Date.now(),
                gameNames: new Map(),
                game: null,
                lastGameStart: 0,
                counter: { key: "", n: 0 },
                user: null,
                userAt: 0,
                mode: "",
                modeAt: 0,
                dataDir: path.join(configDir, "MedalMod", "data", PLUGIN),
                settingsFile: path.join(configDir, "MedalMod", "settings.json"),
                configDir,
                medalDir: path.join(configDir, "Medal"),
            };
            state.counter = readCounter(state, fs);
            this._state = state;
            const hooks = installHooks();
            hooks.observe(PLUGIN, (message) => {
                const params = message.params ?? {};
                if (message.method === "gameStarted") {
                    const id = String(params.categoryId ?? "");
                    const name = String(params.categoryName ?? "").trim();
                    if (id && name) state.gameNames.set(id, name);
                    state.game = { id, name, start: Date.now(), firstClip: 0 };
                    state.lastGameStart = state.game.start;
                } else if (message.method === "gameEnded") {
                    state.game = null;
                } else if (message.method === "gameState" && Array.isArray(params.contexts) && !params.contexts.length) {
                    state.game = null;
                }
            });
            hooks.transform(PLUGIN, (message) => {
                if (!isEnabled(state.settingsFile, PLUGIN)) return message;
                return applyTitle(this, state, message);
            });
        },
        format(fields) {
            return formatTitle(this, this._state, fields ?? {}, false);
        },
    },
});
