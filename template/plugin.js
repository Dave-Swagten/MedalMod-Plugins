// __NAME__: what it does, in a sentence or two, and how it works if that isn't obvious.
//
// This file is loaded by MedalMod in Medal's window (and, if it has native code, in Medal's main process).
// It can't import anything: MedalMod's helpers are on the global `MedalMod` object. See
// https://dave-swagten.github.io/MedalMod/plugins/ for everything a plugin can do.

definePlugin({
    name: "__NAME__",
    description: "Say what it does for the user, in one sentence",
    options: {
        example: {
            type: "boolean",
            label: "An example setting",
            description: "Read it as this.settings.example",
            default: true,
        },
    },
    start() {
        // Runs when the plugin is switched on, and when Medal starts with it on.
        console.log("[__NAME__] started, example is", this.settings.example);
    },
    stop() {
        // Runs when the plugin is switched off: undo everything start() did, so Medal is as it was.
        console.log("[__NAME__] stopped");
    },
});
