# MedalMod Plugins

Plugins for [MedalMod](https://github.com/Dave-Swagten/MedalMod), the unofficial client mod for the Medal.tv desktop app.

**Install them from Medal:** Settings › MedalMod › Plugins › **Browse**. Pick a plugin, click **Install**, restart Medal.
Updates show up there too. You can also [browse the store on the web](https://dave-swagten.github.io/MedalMod-Plugins/).

## Make your own

Anyone can add a plugin with a pull request. See **[CONTRIBUTING.md](CONTRIBUTING.md)**: it takes one command to start
one, and every submission is checked by a bot and tried in Medal by a maintainer before it goes live.

## How it works

```
plugins/<Name>/plugin.js     the plugin, as MedalMod loads it
plugins/<Name>/plugin.json   version, authors, tags
plugins/<Name>/README.md     its page in the store
```

On every push to `main`, [`deploy.yml`](.github/workflows/deploy.yml) checks every plugin and publishes them to GitHub
Pages with an `index.json` that lists each plugin's version and SHA-256. MedalMod reads that index, downloads the
plugin, and refuses it if the hash doesn't match.

| Script | What it does |
| --- | --- |
| `npm run new -- Name` | Starts a plugin from the template |
| `npm run check` | Checks every plugin, as the pull request bot does |
| `npm run build` | Builds the site into `_site/` |
| `npm test` | Tests the scripts |

## Maintainers: setting up the repository

1. **Settings › Pages**: set the source to **GitHub Actions**.
2. **Actions › Labels › Run workflow**, once, to create the labels.
3. **Settings › Rules › Rulesets**, for `main`: require a pull request with 1 approval and code owner review, and the
   status checks **Store check** and **Tested**.
4. **Settings › Actions › General**: require approval for workflows from first-time contributors.

To review a plugin: read the bot's comment and the code, put `plugin.js` in your plugins folder, restart Medal, try
it, then add **status: tested** and approve.

## License

GPL-3.0-or-later. Each plugin belongs to its authors.
