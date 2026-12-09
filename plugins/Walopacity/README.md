# Walopacity

Paints Medal with the colours [pywal](https://github.com/dylanaraps/pywal) took from your wallpaper, and makes
Medal's window background translucent so your desktop shows through. Videos, images and text keep their own pixels —
only the UI backdrop becomes see-through.

Linux only.

[Screenshot: Walopacity running in Medal](https://github.com/Dave-Swagten/MedalMod-Plugins/blob/main/plugins/Walopacity/screenshot.png)

## Requirements

- Linux with a compositor that draws translucent windows. KDE Plasma, GNOME, Hyprland, Sway and most X11 desktops
  with a compositing manager (KWin, Mutter, picom and similar) support this.
- [pywal](https://github.com/dylanaraps/pywal) run at least once, so `~/.cache/wal/colors.json` exists.
- A Medal build for Linux.

Nothing here is tied to one desktop environment: the plugin uses Electron's own window APIs, not KDE, GNOME or
Hyprland rules. It was tested on KDE Plasma Wayland.

## What it does

On start, the plugin reads pywal's palette and injects one small `<style>` into Medal's window. That style replaces
Medal's colour variables (`--color-first-layer`, `--color-brand-primary-400`, `--color-foreground-*` and so on) with
values from your palette. It also clears Electron's own window background, and Medal's root layer gets the palette
background with the opacity you chose, so the desktop shows through it.

You do not pick colours. The plugin uses pywal's background and text colours directly, mixes the layers between them,
and turns the standard terminal accents into Medal's accent colours. Change your wallpaper, run `wal -i`, and the
whole UI follows within a few seconds.

Because the window itself is not faded, videos and screenshots stay fully opaque. Only the interface backdrop becomes
translucent.

`stop()` removes the style and restores the original window background and opacity, so switching the plugin off
leaves Medal as it was.

## Settings

The settings page has five rows:

| Setting | What it does |
| --- | --- |
| **pywal colours file** | Where to read the palette. Defaults to `~/.cache/wal/colors.json`. `~` means your home folder. |
| **Follow pywal changes** | Re-read the palette every few seconds, so a new wallpaper needs no restart. On by default. |
| **Transparent window** | Clear Medal's Electron window background. Turn this off to keep the window solid and only change colours. |
| **Background opacity** | How opaque the window background is: `0` is invisible, `1` is solid. Default `0.45`. |
| **Panel opacity** | How opaque cards, menus and panels are. Keep this high so text stays readable. Default `0.9`. |

## Why it uses native code

A plugin's `start()` runs inside Medal's window, where there is no filesystem access, so it cannot read
`~/.cache/wal/colors.json`. The `native` part runs in Medal's main process and does two things:

- `readWal()` reads and validates pywal's `colors.json`.
- `setWindowTransparent()` / `restoreWindowBackground()` clear and restore Medal's Electron window background. If the
  compositor still treats the window as opaque, they also nudge the window opacity to 99.9% — invisible in practice,
  and the real see-through area still comes from the palette colour's alpha, so videos stay opaque.

That is the only reason for native code. It reads one file, changes two window properties, and never touches the
network or starts other programs.

Because the plugin has native code, MedalMod asks you to restart Medal once after switching it on.

## Installing

From the store: open **Settings › MedalMod › Plugins › Browse**, install **Walopacity**, accept the native-code
warning, then restart Medal.

Manually: copy `plugin.js` into MedalMod's plugins folder, restart Medal, open **Settings › MedalMod › Plugins** and
switch **Walopacity** on. Accept the native-code warning and restart once more.

## Troubleshooting

- **Nothing changes.** Check that `~/.cache/wal/colors.json` exists and that the path in the settings points at it.
  MedalMod's console (`Ctrl+Shift+I`) prints a warning when the file cannot be read.
- **Colours change but the background stays solid.** Either **Transparent window** is off, or your compositor does not
  draw translucent windows. X11 needs a compositing manager; Wayland compositors generally support it already.
- **Text is hard to read.** Raise **Panel opacity** or **Background opacity**. If the wallpaper is very light, try a
  darker pywal palette or turn **Transparent window** off.
