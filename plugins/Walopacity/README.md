# Walopacity

Makes Medal's window background translucent on Linux, so your desktop shows through. Optionally it also paints Medal
with the colours [pywal](https://github.com/dylanaraps/pywal) took from your wallpaper. Videos, images and text keep
their own pixels — only the UI backdrop becomes see-through.

Linux only.

[Screenshot: Walopacity running in Medal](https://github.com/Dave-Swagten/MedalMod-Plugins/blob/main/plugins/Walopacity/screenshot.png)

## Requirements

- Linux with a compositor that draws translucent windows. KDE Plasma, GNOME, Hyprland, Sway and most X11 desktops
  with a compositing manager (KWin, Mutter, picom and similar) support this.
- A Medal build for Linux.
- [pywal](https://github.com/dylanaraps/pywal), only if you want pywal colours. Run it at least once so
  `~/.cache/wal/colors.json` exists.

Nothing here is tied to one desktop environment: the plugin uses Electron's own window APIs, not KDE, GNOME or
Hyprland rules. It was tested on KDE Plasma Wayland, and the transparency follows MedalMod's built-in themes and
Medal's default look.

## What it does

The plugin injects one small `<style>` into Medal's window and clears Electron's own window background. Medal's root
layer then paints the backdrop with an alpha channel, so only the UI background becomes translucent.

**Use pywal colours on:** the style replaces Medal's background, text and accent variables with values from pywal's
palette. The in-between layers are mixed from the palette's background and text colours, so every wallpaper stays
readable without any per-colour setup. While this switch is on, the plugin re-reads `colors.json` at the **Palette
refresh rate** you set, so running `wal -i` updates Medal without a restart.

**Use pywal colours off:** the plugin changes no colours at all. It reads Medal's active theme values for the
background layers, adds alpha to them, and leaves text, accents, borders and images untouched. This also works with
Medal's default look or with no theme, so you can combine Walopacity with any MedalMod theme that uses Medal's colour
variables.

Toggles and sliders apply immediately. Switching pywal colours off and on does not need a restart.

`stop()` removes the style and restores the original window background and opacity, so switching the plugin off
leaves Medal as it was.

## Settings

| Setting | What it does |
| --- | --- |
| **Use pywal colours** | Paint Medal with pywal's palette and follow palette changes. Turn it off to keep the active theme's colours and only make the window translucent. Applies immediately. |
| **pywal colours file** | Where to read the palette. Defaults to `~/.cache/wal/colors.json`. Only read while **Use pywal colours** is on. `~` means your home folder. |
| **Palette refresh rate** | How often to re-read the palette, in seconds, from 0 to 3000. `0` reads it once after launch and never again; `1`-`4` are treated as `5`. Default `5`. |
| **Transparent window** | Clear Medal's Electron window background. Turn this off to keep the window solid and only change colours. |
| **Background opacity** | How opaque the window background is: `0` is invisible, `1` is solid. Default `0.45`. |
| **Panel opacity** | How opaque cards, menus and panels are. Keep this high so text stays readable. Default `0.9`. |

## Why it uses native code

A plugin's `start()` runs inside Medal's window, where there is no filesystem access, so it cannot read
`~/.cache/wal/colors.json`. The `native` part runs in Medal's main process and does two things:

- `readWal()` reads and validates pywal's `colors.json`, only when **Use pywal colours** is on.
- `setWindowTransparent()` / `restoreWindowBackground()` clear and restore Medal's Electron window background. If the
  compositor still treats the window as opaque, they also nudge the window opacity to 99.9% — invisible in practice,
  and the real see-through area still comes from the background colour's alpha, so videos stay opaque.

That is the only reason for native code. It reads one file, changes two window properties, and never touches the
network or starts other programs.

Because the plugin has native code, MedalMod asks you to restart Medal once after switching it on.

## Installing

From the store: open **Settings › MedalMod › Plugins › Browse**, install **Walopacity**, accept the native-code
warning, then restart Medal.

Manually: copy `plugin.js` into MedalMod's plugins folder, restart Medal, open **Settings › MedalMod › Plugins** and
switch **Walopacity** on. Accept the native-code warning and restart once more.

## Troubleshooting

- **Pywal colours are still showing.** Open Walopacity's settings and turn **Use pywal colours** off. In 1.0.2 this
  replaces the old **Follow pywal changes** switch, which only controlled reloading and did not disable the colours.
  If that old switch was off before updating, 1.0.2 starts with pywal colours off.
- **Nothing changes.** Check that the compositor draws translucent windows. If **Use pywal colours** is on, also check
  that `~/.cache/wal/colors.json` exists and that the path in the settings points at it. MedalMod's console
  (`Ctrl+Shift+I`) prints a warning when the file cannot be read.
- **Colours change but the background stays solid.** Either **Transparent window** is off, or your compositor does not
  draw translucent windows. X11 needs a compositing manager; Wayland compositors generally support it already.
- **Text is hard to read.** Raise **Panel opacity** or **Background opacity**. If the wallpaper is very light, try a
  darker pywal palette or turn **Transparent window** off.
- **A custom theme keeps an opaque background.** Make the theme set Medal's colour variables (`--color-first-layer`,
  `--color-second-layer`, `--color-third-layer` and the matching `--color-neutral-*` layers) instead of using
  background images or hard-coded colours.
