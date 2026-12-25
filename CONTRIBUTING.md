# Adding a plugin to the store

Anyone can submit a plugin. Every plugin is checked by a bot, read by a maintainer and tried in Medal before it goes
live, so people installing it from Medal's settings can trust it.

New to this? MedalMod's docs explain [how to write a plugin](https://dave-swagten.github.io/MedalMod/plugins/) and give
a short version of [sharing one](https://dave-swagten.github.io/MedalMod/plugins/sharing/).

## 1. Write it

You'll need [Node.js](https://nodejs.org) 22 or newer and git.

```bash
git clone https://github.com/<you>/MedalMod-Plugins   # your fork
cd MedalMod-Plugins
npm run new -- MyPlugin
```

That makes `plugins/MyPlugin/` with three files:

| File | What it is |
| --- | --- |
| `plugin.js` | The plugin: one file that calls `definePlugin({...})` once, the same as a [drop-in plugin](https://dave-swagten.github.io/MedalMod/plugins/). |
| `plugin.json` | Store details: `version`, `authors`, `tags`, and optionally `minMedalMod` and `changes`. |
| `README.md` | What the store's **How to use it** link opens: what it does, how to use it, what each setting does. |

You can add one `screenshot.png`, `.jpg` or `.webp` (up to 1 MB), which the store's website shows. Plugins
that change how Medal looks should have one.

**plugin.json:**

```json
{
    "version": "1.0.0",
    "authors": [{ "name": "Your name", "github": "your-github-username" }],
    "tags": ["player"],
    "minMedalMod": "0.11.0",
    "changes": "First version."
}
```

- `version`: `major.minor.patch`. Bump it with every change, or MedalMod won't offer the update.
- `authors`: everyone who may change the plugin later. Your GitHub username must be in it.
- `tags`: 1 to 4 of `player`, `library`, `recording`, `upload`, `ui`, `privacy`, `social`, `notifications`, `utility`, `linux`, `windows`, `fun`.
- `minMedalMod`: the oldest MedalMod your plugin works with, if it uses something new.
- `changes`: what's new in this version, shown next to the **Update** button.

The plugin's name, description and which systems it runs on (`platforms`) come from `plugin.js`, so they're only written once.

## 2. Try it in Medal

Copy `plugin.js` into MedalMod's plugins folder as `MyPlugin.js` (**Settings › MedalMod › Plugins › Plugins folder**),
switch it on and use it. It shows up right away, and reloads when you save it again. If it has patches or native code,
restart Medal first. Then check:

- It does what the description says, and nothing else.
- Switching it **off** puts Medal back exactly as it was: no leftover buttons, styles or listeners.
- Its settings work and survive a restart.
- The DevTools console (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>I</kbd>) shows no errors from it.

Then run the store's check:

```bash
npm run check
```

## 3. Open a pull request

Fill in the template: how you tested it, on which system, with a screenshot or short video. Within a minute a bot
comments with what it found and labels the pull request:

| Label | Means |
| --- | --- |
| `type: new plugin`, `type: plugin update` | What the pull request does |
| `risk: native code` | Runs code outside Medal's window, with full access to the PC. Reviewed more closely. |
| `risk: patches` | Changes Medal's code; may break when Medal updates. |
| `risk: flagged` | Has lines the reviewer should look at closely, like network requests or `eval`. Not an error. |
| `checks: failed` | Something to fix. The bot's comment says what. |
| `status: needs testing` | Waiting for a maintainer to try it in Medal. |
| `status: changes requested` | Waiting for you. |
| `status: tested` | A maintainer tried it and it works. It can be merged. |

A pull request that changes plugins can't merge without `status: tested`, and a new push removes it again: the new
code needs trying too. Once merged, the plugin shows up in everyone's **Browse** tab within a few minutes.

## Rules

Plugins that break these are closed:

1. **Readable code.** `plugin.js` is the source, not minified, bundled or obfuscated. Lines over 1000 characters fail the check.
2. **Does what it says.** No hidden behaviour. If it sends anything over the network, the README says what and where.
3. **No Premium unlocks** or getting around Medal's limits, and nothing that acts on other people's accounts (auto-likes, follow bots, view bots).
4. **No collecting data** about the user beyond what the plugin needs to work, and none sent to third parties.
5. **Native code only when it's needed** (reading files, starting programs), and the pull request says why.
6. **Clean up.** `stop()` undoes what `start()` did.
7. **Your work.** You wrote it or may share it, and it's licensed GPL-3.0-or-later like the rest of the store.

## Updating a plugin

Change the files, bump `version` and write `changes`. Only the plugin's authors (and maintainers) can change it; to
help with someone else's plugin, ask them to add you to `authors`. After a Medal update breaks a plugin, a fix from
anyone is welcome: open an issue first, or ask an author to merge your fix.

## Removing a plugin

Delete its folder in a pull request. People who installed it keep their copy, but it no longer shows in the store or gets updates.
