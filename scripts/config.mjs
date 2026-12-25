// Settings for the store's scripts and workflows.

/** May change any plugin and the store itself; their pull requests skip the author check */
export const MAINTAINERS = ["Dave-Swagten"];

/** Where the store is published; MedalMod reads index.json from here */
export const SITE_URL = "https://dave-swagten.github.io/MedalMod-Plugins/";

export const REPO_URL = "https://github.com/Dave-Swagten/MedalMod-Plugins";

/**
 * Labels the review bot manages: it adds and removes these to match each pull request. Any other label (the
 * status ones especially) is left to people. Must exist in .github/labels.json.
 */
export const BOT_LABELS = [
    "type: new plugin", "type: plugin update", "type: plugin removal", "type: store",
    "risk: native code", "risk: patches", "risk: flagged",
    "platform: windows", "platform: linux",
    "checks: failed",
];

/** Added once to a pull request that changes plugins, unless it already has a status label */
export const NEEDS_TESTING = "status: needs testing";
export const STATUS_PREFIX = "status: ";
/** Plugin changes can only merge with this label (see the "Tested" check) */
export const TESTED = "status: tested";
