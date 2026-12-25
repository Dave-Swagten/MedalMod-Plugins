// Walopacity: makes Medal's window background translucent on Linux and can
// paint the UI with the colours pywal picked from your wallpaper.
//
// Transparency works with any active theme: Medal's own theme variables get an
// alpha channel, so no colours are replaced when pywal is off. Reading pywal's
// colors.json and clearing the window background happen in Medal's main
// process, so they live in `native`. Nothing here uses the network or starts
// other programs.
//
// Background transparency is done by clearing Electron's window background and
// letting the page's background layer carry an alpha channel. Video players and
// images keep their own pixels, so only the UI backdrop becomes see-through.

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

function clamp(value, low, high) {
    const number = Number(value);
    if (!Number.isFinite(number)) return low;
    return Math.min(high, Math.max(low, number));
}

function parseHex(value) {
    const match = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(value ?? "").trim());
    if (!match) return null;
    let hex = match[1];
    if (hex.length === 3) hex = hex.replace(/./g, (character) => character + character);
    if (hex.length === 8) hex = hex.slice(2);
    return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
    };
}

function toHex({ r, g, b }) {
    const part = (value) => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, "0");
    return `#${part(r)}${part(g)}${part(b)}`;
}

// `weight` is how much of `first` the result keeps: 1 is all first, 0 is all second.
function mix(first, second, weight) {
    const a = parseHex(first);
    const b = parseHex(second);
    if (!a || !b) return first;
    const w = clamp(weight, 0, 1);
    return toHex({
        r: a.r * w + b.r * (1 - w),
        g: a.g * w + b.g * (1 - w),
        b: a.b * w + b.b * (1 - w),
    });
}

function rgba(value, alpha) {
    const rgb = parseHex(value);
    if (!rgb) return value;
    const a = clamp(alpha, 0, 1);
    if (a >= 1) return toHex(rgb);
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.round(a * 1000) / 1000})`;
}

// How colourful a palette entry is, so the accent can be picked automatically.
function chroma(value) {
    const rgb = parseHex(value);
    if (!rgb) return -1;
    const high = Math.max(rgb.r, rgb.g, rgb.b);
    const low = Math.min(rgb.r, rgb.g, rgb.b);
    if (high === 0) return -1;
    const saturation = (high - low) / high;
    const lightness = (high + low) / 510;
    return saturation * (1 - Math.abs(lightness - 0.55) * 1.4);
}

function autoAccent(colors) {
    let best = colors.color4;
    let score = -1;
    for (let i = 1; i < 16; i += 1) {
        const current = chroma(colors[`color${i}`]);
        if (current > score) {
            score = current;
            best = colors[`color${i}`];
        }
    }
    return best;
}

// Builds Medal's 50..950 scale for one family, mixing towards the text colour on
// the light side and towards the window background on the dark side. Same idea
// as MedalMod's built-in themes, so cards and buttons keep their depth.
function scale(name, colour, towardsLight, towardsDark, anchor) {
    const at = STEPS.indexOf(anchor);
    return STEPS.map((step, index) => {
        const distance = index - at;
        if (distance === 0) return `--color-${name}-${step}:${colour}`;
        const towards = distance < 0 ? towardsLight : towardsDark;
        const keep = Math.max(16, 100 - Math.abs(distance) * (distance < 0 ? 18 : 14));
        return `--color-${name}-${step}:color-mix(in oklab,${colour} ${keep}%,${towards})`;
    });
}

// Saved so turning the plugin off puts the original window background back.
const savedBackgrounds = new Map();

function isMedalWindow(win) {
    try {
        if (win.isDestroyed()) return false;
        const url = win.webContents.getURL() || "";
        return win.getTitle() === "Medal" || url.includes("renderer.min.html");
    } catch {
        return false;
    }
}

function medalWindows() {
    const { BrowserWindow } = require("electron");
    return BrowserWindow.getAllWindows().filter(isMedalWindow);
}

function resolveHome(file) {
    const os = require("os");
    const path = require("path");
    const target = String(file || "~/.cache/wal/colors.json").trim();
    if (target === "~") return os.homedir();
    if (target.startsWith("~/")) return path.join(os.homedir(), target.slice(2));
    return target;
}

definePlugin({
    name: "Walopacity",
    description: "Makes Medal's window background translucent and can paint the UI with your pywal colours",
    platforms: ["linux"],
    options: {
        useWalColors: {
            type: "boolean",
            label: "Use pywal colours",
            description: "Paint Medal with pywal's palette. Turn off to keep the active theme's colours and only make the window translucent",
            default: true,
            onChange() {
                this.apply?.();
                if (this.settings.useWalColors !== false) this.reload?.();
            },
        },
        walPath: {
            type: "string",
            label: "pywal colours file",
            description: "The colors.json pywal writes. Only read while Use pywal colours is on. ~ means your home folder",
            placeholder: "~/.cache/wal/colors.json",
            default: "~/.cache/wal/colors.json",
            onChange() {
                if (this.settings.useWalColors !== false) this.reload?.();
            },
        },
        refreshSeconds: {
            type: "number",
            label: "Palette refresh rate",
            description: "How often to re-read the palette, in seconds 5-3000. 0 - only refreshes on launch",
            min: 0,
            max: 3000,
            step: 1,
            default: 5,
            onChange() {
                if (this.style) this.startTimer?.();
            },
        },
        transparentWindow: {
            type: "boolean",
            label: "Transparent window",
            description: "Clear Medal's own window background so the theme or palette background can be see-through",
            default: true,
            onChange() {
                this.apply?.();
            },
        },
        backgroundOpacity: {
            type: "number",
            label: "Background opacity",
            description: "How opaque the window background is. 0 is invisible, 1 is solid",
            min: 0,
            max: 1,
            step: 0.05,
            default: 0.45,
            onChange() {
                this.apply?.();
            },
        },
        panelOpacity: {
            type: "number",
            label: "Panel opacity",
            description: "How opaque cards and panels are. Keep this high so text stays readable",
            min: 0,
            max: 1,
            step: 0.05,
            default: 0.9,
            onChange() {
                this.apply?.();
            },
        },
    },

    native: {
        // Reads pywal's palette. `fs` only exists here, in Medal's main process.
        readWal(file) {
            const fs = require("fs");
            const target = resolveHome(file);
            const stat = fs.statSync(target);
            const data = JSON.parse(fs.readFileSync(target, "utf8"));

            const colors = {};
            for (let i = 0; i < 16; i += 1) {
                const value = data?.colors?.[`color${i}`];
                if (typeof value !== "string" || !parseHex(value)) {
                    throw new Error(`pywal's colour ${i} is missing or not a hex colour`);
                }
                colors[`color${i}`] = value.trim();
            }

            const special = data?.special ?? {};
            const background =
                typeof special.background === "string" && parseHex(special.background)
                    ? special.background.trim()
                    : colors.color0;
            const foreground =
                typeof special.foreground === "string" && parseHex(special.foreground)
                    ? special.foreground.trim()
                    : colors.color15;

            return { ok: true, path: target, mtime: stat.mtimeMs, colors, background, foreground };
        },

        // Makes Medal's window surface see-through. The page's background layer
        // supplies the colour; we only clear Electron's own backdrop.
        setWindowTransparent() {
            let changed = 0;
            for (const win of medalWindows()) {
                if (!savedBackgrounds.has(win.id)) {
                    savedBackgrounds.set(win.id, {
                        background: win.getBackgroundColor(),
                        opacity: win.getOpacity(),
                    });
                }
                win.setBackgroundColor("#00000000");
                // Wayland compositors only honour per-pixel alpha when the
                // window is marked non-opaque. Electron does that when window
                // opacity is below 1, so nudge it by a tenth of a percent:
                // invisible in practice, and the page's own alpha still does
                // the actual see-through work, so videos stay opaque.
                if (win.getOpacity() >= 1) win.setOpacity(0.999);
                changed += 1;
            }
            return changed;
        },

        restoreWindowBackground() {
            for (const win of medalWindows()) {
                const saved = savedBackgrounds.get(win.id);
                if (!saved) continue;
                win.setBackgroundColor(saved.background || "#000000");
                win.setOpacity(saved.opacity ?? 1);
            }
            savedBackgrounds.clear();
            return true;
        },
    },

    async start() {
        if (typeof process !== "undefined" && process.platform && process.platform !== "linux") {
            console.info("[Walopacity] This plugin only runs on Linux.");
            return;
        }
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        // 1.0.1 called the colour switch "Follow pywal changes", and turning it
        // off did not stop the colours. Respect that old preference once, then
        // use the new switch from then on.
        if (this.settings.liveReload === false) {
            if (this.settings.useWalColors !== false) this.settings.useWalColors = false;
            this.settings.liveReload = true; // only migrate once
        }
        this.palette = null;
        this.lastMtime = 0;
        this.createStyle();
        const loaded = this.settings.useWalColors !== false ? await this.loadPalette(false) : false;
        if (!this.style) return; // switched off while pywal was being read
        // apply() also covers the case where pywal is missing or turned off:
        // the window still becomes translucent over the active theme.
        if (!loaded) this.apply();
        this.startTimer();
    },

    // Re-reads the palette on the configured interval. 0 means "after launch
    // only"; 1-4 seconds are raised to 5 so the file is not polled too often.
    startTimer() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        const raw = Number(this.settings.refreshSeconds);
        const value = Number.isFinite(raw) ? Math.round(Math.min(3000, Math.max(0, raw))) : 5;
        const seconds = value === 0 ? 0 : Math.max(5, value);
        if (seconds === 0) return;
        this.timer = setInterval(() => {
            if (this.settings.useWalColors !== false) this.loadPalette(true);
        }, seconds * 1000);
    },

    // MedalMod starts plugins before the page has a <head>, and appending to a
    // missing <head> throws. Hold on to the style and attach it as soon as the
    // document is ready; apply() can fill it in before then.
    createStyle() {
        document.getElementById("walopacity-style")?.remove();
        const style = document.createElement("style");
        style.id = "walopacity-style";
        this.style = style;
        const attach = () => {
            if (this.style !== style) return; // stopped meanwhile
            if (document.head) document.head.append(style);
            else if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", attach, { once: true });
                return;
            } else {
                (document.documentElement ?? document).append(style);
            }
            // The style may have been filled in before the page was ready. Now
            // that it is live, it is safe to clear the window surface.
            if (this.style.textContent) this.syncWindow();
        };
        attach();
    },

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.style) {
            this.style.remove();
            this.style = null;
        }
        try {
            const call = this.native.restoreWindowBackground();
            if (call && typeof call.catch === "function") call.catch(() => {});
        } catch {
            // Native code is unavailable while Medal is closing; nothing to restore.
        }
        this.palette = null;
    },

    reload() {
        this.lastMtime = 0;
        return this.loadPalette(false);
    },

    async loadPalette(silent) {
        let result;
        try {
            result = await this.native.readWal(this.settings.walPath);
        } catch (error) {
            if (!silent) console.warn("[Walopacity] Could not read pywal:", error?.message ?? error);
            return false;
        }
        if (!result || result.ok !== true) {
            if (!silent) console.warn("[Walopacity] pywal did not return a usable palette");
            return false;
        }
        if (!this.style) return false; // switched off while the file was being read
        if (this.palette && result.mtime === this.lastMtime) return true;
        this.lastMtime = result.mtime;
        this.palette = result;
        this.apply();
        return true;
    },

    syncWindow() {
        try {
            // Before the style is attached the window would be see-through
            // with nothing behind it, so leave Medal solid until then.
            const transparent =
                !!this.settings.transparentWindow && this.style?.isConnected === true;
            const call = transparent
                ? this.native.setWindowTransparent()
                : this.native.restoreWindowBackground();
            if (call && typeof call.catch === "function") call.catch(() => {});
        } catch {
            // The plugin was turned on without a restart; colours still work.
        }
    },

    apply() {
        if (!this.style) return;
        const settings = this.settings;
        const palette = this.palette;
        const transparent = !!settings.transparentWindow;
        const backgroundAlpha = clamp(settings.backgroundOpacity, 0, 1);
        const panelAlpha = clamp(settings.panelOpacity, 0, 1);

        if (settings.useWalColors !== false && palette) {
            const colors = palette.colors;

            // pywal gives one background, one text colour and sixteen accents.
            // The in-between layers are mixed from those, so every wallpaper
            // stays readable without any per-colour setup.
            const background = palette.background;
            const text = palette.foreground;
            const layer2 = mix(background, text, 0.94);
            const layer3 = mix(background, text, 0.88);
            const textSoft = mix(text, background, 0.78);
            const textDim = mix(text, background, 0.56);
            const stroke = mix(text, background, 0.34);
            const neutral = mix(background, text, 0.9);
            const accent = autoAccent(colors);
            const secondary = colors.color3;
            const tertiary = colors.color4;
            const quaternary = colors.color5;
            const danger = colors.color1;
            const success = colors.color2;
            const warning = colors.color3;
            const selection = accent;
            const bg = transparent ? backgroundAlpha : 1;
            const panel = transparent ? panelAlpha : 1;

            const vars = [
                `--color-first-layer:${rgba(background, bg)}`,
                `--color-neutral-1000:${rgba(background, bg)}`,
                `--color-foreground-1000:${rgba(background, bg)}`,
                `--color-second-layer:${rgba(layer2, panel)}`,
                `--color-foreground-950:${rgba(layer2, panel)}`,
                `--color-third-layer:${rgba(layer3, panel)}`,
                `--color-foreground-0:${text}`,
                `--color-foreground-300:${textSoft}`,
                `--color-foreground-500:${textDim}`,
                `--color-foreground-700:${mix(text, background, 0.55)}`,
                `--color-stroke-0:${text}`,
                `--color-stroke-500:${stroke}`,
                `--color-neutral-0:${text}`,
                `--color-neutral-100:${mix(neutral, text, 0.15)}`,
                `--color-neutral-200:${mix(neutral, text, 0.3)}`,
                `--color-neutral-300:${mix(neutral, text, 0.45)}`,
                `--color-neutral-500:${mix(neutral, text, 0.6)}`,
                `--color-neutral-700:${mix(neutral, text, 0.75)}`,
                `--color-neutral-800:${rgba(mix(neutral, text, 0.84), panel)}`,
                `--color-neutral-900:${rgba(mix(neutral, text, 0.92), panel)}`,
                `--color-neutral-950:${rgba(neutral, bg)}`,
            ];
            vars.push(...scale("brand-primary", accent, text, background, 400));
            vars.push(...scale("brand-secondary", secondary, text, background, 400));
            vars.push(...scale("brand-tertiary", tertiary, text, background, 400));
            vars.push(...scale("brand-quaternary", quaternary, text, background, 400));
            vars.push(...scale("danger", danger, text, background, 500));
            vars.push(...scale("success", success, text, background, 500));
            vars.push(...scale("warning", warning, text, background, 500));

            // `:root:root` outranks MedalMod's own unlayered `:root` theme
            // rules, which may be appended to the page after this style.
            const rules = [`:root:root{${vars.join(";")}}`];
            // Medal paints its content on top of the window's own background.
            // With that background cleared, `#app` supplies the colour, and the
            // alpha in `--color-first-layer` lets the desktop show through.
            rules.push("#app{background-color:var(--color-first-layer)!important}");
            rules.push(
                transparent
                    ? "html,body{background-color:transparent!important}"
                    : "html,body{background-color:var(--color-first-layer)!important}",
            );
            rules.push(`:root::selection{background:${rgba(selection, 0.35)};color:${text}}`);
            this.style.textContent = rules.join("\n");
        } else if (transparent) {
            this.style.textContent = this.themeTransparencyCss(backgroundAlpha, panelAlpha);
        } else {
            // Nothing to paint: leave the active theme exactly as it is.
            this.style.textContent = "";
        }
        this.syncWindow();
    },

    // Makes the window translucent without changing any colours: Medal's own
    // theme values are read through separate variables, then alpha versions are
    // put on body. The two levels avoid a custom-property self-reference, so a
    // theme change later follows automatically.
    themeTransparencyCss(backgroundAlpha, panelAlpha) {
        const percent = (value) => Math.round(clamp(value, 0, 1) * 1000) / 10;
        const layers = [
            ["first-layer", backgroundAlpha],
            ["neutral-1000", backgroundAlpha],
            ["foreground-1000", backgroundAlpha],
            ["second-layer", panelAlpha],
            ["foreground-950", panelAlpha],
            ["third-layer", panelAlpha],
            ["neutral-950", backgroundAlpha],
            ["neutral-900", panelAlpha],
            ["neutral-800", panelAlpha],
        ];
        const captures = layers.map(([name]) => `--walopacity-${name}:var(--color-${name})`);
        const overrides = layers.map(
            ([name, alpha]) =>
                `--color-${name}:color-mix(in srgb,var(--walopacity-${name}) ${percent(alpha)}%,transparent)`,
        );
        return [
            `:root{${captures.join(";")}}`,
            // Higher specificity than a theme's own `body` or `:root` rules.
            `:root:root body{${overrides.join(";")}}`,
            "#app{background-color:var(--color-first-layer)!important}",
            "html,body{background-color:transparent!important}",
        ].join("\n");
    },
});
