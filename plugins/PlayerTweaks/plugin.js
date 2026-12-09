// PlayerTweaks: a default speed and volume for Medal's clip player, and keys to step frames and change speed.
//
// Medal's player is a plain <video> inside the library's preview and the feed's theater. Media events don't bubble,
// but they do pass through the document in the capture phase, so one listener there sees every clip that opens.

/** Where Medal plays a clip: the library's preview and the feed's theater */
const PLAYERS = '[data-testid="preview-modal"], [data-testid="clip-theater-dialog"]';
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
/** One frame at 60 fps; Medal records at 30 or 60, and 1/60 s is a frame or half of one */
const FRAME = 1 / 60;

let onLoaded, onVolume, onKey, onChoose;
/** Volume changes we make ourselves, so they aren't remembered as the user's */
let settingVolume = false;

const inPlayer = el => el instanceof Element && !!el.closest(PLAYERS);
const isField = t => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Text fields the user picked: clicked into, or typed a letter in. When a clip opens, Medal puts the cursor in its
 * title box by itself; until the user picks that box, the player's keys still work.
 */
let chosen = new WeakSet();
const typing = t => isField(t) && (!inPlayer(t) || chosen.has(t));

function openVideo() {
    const players = document.querySelectorAll(PLAYERS);
    return players[players.length - 1]?.querySelector("video") ?? null;
}

/** A short label over the player, like "1.5×", that fades out */
function flash(video, text) {
    const host = video.parentElement;
    if (!host) return;
    let label = host.querySelector(".medalmod-playertweaks-flash");
    if (!label) {
        label = document.createElement("div");
        label.className = "medalmod-playertweaks-flash";
        Object.assign(label.style, {
            position: "absolute", top: "16px", left: "50%", transform: "translateX(-50%)", zIndex: "5", pointerEvents: "none",
            padding: "4px 12px", borderRadius: "999px", background: "rgba(0,0,0,.7)", color: "#fff", font: "600 14px sans-serif",
            transition: "opacity .3s",
        });
        if (getComputedStyle(host).position === "static") host.style.position = "relative";
        host.append(label);
    }
    label.textContent = text;
    label.style.opacity = "1";
    clearTimeout(label._hide);
    label._hide = setTimeout(() => { label.style.opacity = "0"; }, 900);
}

definePlugin({
    name: "PlayerTweaks",
    description: "A default speed and volume for the clip player, plus keys to step frame by frame and change the speed",
    options: {
        speed: {
            type: "select",
            label: "Default speed",
            description: "How fast clips start playing",
            default: 1,
            choices: SPEEDS.map(s => ({ label: s === 1 ? "Normal" : `${s}×`, value: s })),
        },
        volume: {
            type: "number",
            label: "Default volume",
            description: "From 0 to 100. Clips start at this volume",
            default: 100,
            min: 0,
            max: 100,
            step: 5,
        },
        rememberVolume: {
            type: "boolean",
            label: "Remember volume",
            description: "Changing the volume in the player makes that the new default",
            default: true,
        },
        keys: {
            type: "boolean",
            label: "Keyboard shortcuts",
            description: "With a clip open: , and . step one frame back or forward (pausing the clip), < and > change the speed",
            default: true,
        },
    },
    start() {
        const settings = this.settings;

        onLoaded = e => {
            const video = e.target;
            if (!(video instanceof HTMLVideoElement) || !inPlayer(video)) return;
            video.playbackRate = Number(settings.speed) || 1;
            // Medal's player keeps playbackRate when it changes source, so set it on every load
            video.defaultPlaybackRate = video.playbackRate;
            settingVolume = true;
            video.volume = Math.min(1, Math.max(0, Number(settings.volume) / 100));
            queueMicrotask(() => { settingVolume = false; });
        };
        onVolume = e => {
            const video = e.target;
            if (settingVolume || !settings.rememberVolume || !(video instanceof HTMLVideoElement) || !inPlayer(video)) return;
            const percent = Math.round(video.volume * 100);
            if (percent !== settings.volume) settings.volume = percent;
        };
        onChoose = e => {
            if (e.type === "pointerdown") {
                const field = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]");
                if (field) chosen.add(field);
            } else if (e.key === "Tab" || (e.key.length === 1 && !",.<>".includes(e.key) && isField(e.target))) {
                // tabbing into a field, or typing in one
                setTimeout(() => { if (isField(document.activeElement)) chosen.add(document.activeElement); });
            }
        };
        onKey = e => {
            if (!settings.keys || e.ctrlKey || e.altKey || e.metaKey || typing(e.target)) return;
            const video = openVideo();
            if (!video) return;
            if (e.key === "," || e.key === ".") {
                e.preventDefault();
                e.stopImmediatePropagation();
                video.pause();
                const to = video.currentTime + (e.key === "." ? FRAME : -FRAME);
                video.currentTime = Math.min(Math.max(0, to), Math.max(0, (video.duration || 0) - 0.01));
            } else if (e.key === "<" || e.key === ">") {
                e.preventDefault();
                e.stopImmediatePropagation();
                const i = SPEEDS.findIndex(s => s >= video.playbackRate - 0.001);
                const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 3 : i) + (e.key === ">" ? 1 : -1)))];
                video.playbackRate = next;
                flash(video, next === 1 ? "Normal speed" : `${next}×`);
            }
        };

        document.addEventListener("loadedmetadata", onLoaded, true);
        document.addEventListener("volumechange", onVolume, true);
        window.addEventListener("pointerdown", onChoose, true);
        window.addEventListener("keydown", onChoose, true);
        window.addEventListener("keydown", onKey, true);
    },
    stop() {
        document.removeEventListener("loadedmetadata", onLoaded, true);
        document.removeEventListener("volumechange", onVolume, true);
        window.removeEventListener("pointerdown", onChoose, true);
        window.removeEventListener("keydown", onChoose, true);
        window.removeEventListener("keydown", onKey, true);
        chosen = new WeakSet();
        document.querySelectorAll(".medalmod-playertweaks-flash").forEach(el => el.remove());
    },
});
