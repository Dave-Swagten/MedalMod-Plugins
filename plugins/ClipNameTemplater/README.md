# ClipNameTemplater

Names new Medal clips from a template instead of leaving them **Untitled**.

Linux only. The title is written before Medal creates the clip, so Medal's library and the uploaded copy get the
same name.

## Settings

| Setting | What it does |
| --- | --- |
| **Clip name template** | The name to build. Default: `{game_name} - {date} {time}`. |
| **Name when no game is detected** | Used when Medal has no game for the clip. Default: `Desktop`. |
| **`{date}` format** | Format pattern for `{date}`, e.g. `dd.MM.yyyy`. `{date_ISO}` is always `YYYY-MM-DD`. |
| **`{time}` format** | Format pattern for `{time}`, e.g. `HH:mm:ss`. |
| **`{counter}` sequence** | Scope of `{counter}`: off, per day, per game or per session. |
| **Also name screenshots** | Use the same template for screenshots. Off by default. |
| **Also name session recordings** | Use the same template for session recordings. Off by default. |

### Date and time formats

`{date}` and `{time}` formats are free text. Characters outside the tokens are kept as written, and `[text]` is
kept literally.

| Format | Tokens |
| --- | --- |
| `{date}` | `yyyy` / `yy` year, `MMMM` / `MMM` month name, `MM` / `M` month number, `dddd` / `ddd` / `EEEE` / `EEE` weekday name, `dd` / `d` day |
| `{time}` | `HH` / `H` 24-hour, `hh` / `h` 12-hour, `mm` / `m` minutes, `ss` / `s` seconds, `tt` / `A` / `AM/PM` AM/PM, `TT` / `a` am/pm |

## Template tokens

| Token | Value |
| --- | --- |
| `{game_name}` | Medal's name for the game, or the fallback above |
| `{date}` | Local date, in the custom `{date}` format |
| `{time}` | Local time, in the custom `{time}` format |
| `{date_ISO}` | Local date as `YYYY-MM-DD` |
| `{datetime_ISO}` | UTC timestamp in ISO 8601 form |
| `{account_nickname}` | Your Medal display name |
| `{session_start_time}` | Start of the current or most recent game session, or the clip time when no game has been detected |
| `{session_start_datetime}` | The same, with the date |
| `{game_id}` | Medal category id |
| `{clip_id}` | Clip UUID |
| `{clip_length}` | Clip length as `mm:ss` or `h:mm:ss` |
| `{resolution}` | Video size, e.g. `1920x1080`. Only probed when the token is used |
| `{process_name}` | The process name Medal's recorder reports, e.g. `java`. This is not always the game's executable name |
| `{recording_mode}` | `Desktop` or `Game` |
| `{subgame_id}` | Roblox subgame id, when Medal knows it |
| `{weekday}`, `{month}`, `{year}`, `{month_num}`, `{day}`, `{hour}`, `{minute}`, `{second}` | Date and time parts |
| `{timestamp}`, `{timestamp_s}` | Unix time in milliseconds or seconds |
| `{counter}` | A `001`-style sequence, with the selected scope |
| `{account_id}` | Your Medal user id |
| `{{` / `}}` | A literal `{` / `}` |

Unknown tokens are left as written, so a typo is easy to spot. The finished title is trimmed, whitespace-collapsed,
stripped of control characters and limited to 200 characters. Titles are single-line.

## What it does

On Linux, medaltv-linux's recorder sends Medal a `contentCreate` message when a clip is saved. The native part of the
plugin runs in Medal's main process and changes that message before Medal inserts the clip. The top-level title and
the metadata title are both set, so the local clip and its cloud copy use the same name.

The game name comes from the recorder's `gameStarted` message. The account name and id come from Medal's local
`store/user.json`. The session start is when Medal detected the current or most recent game; if no game has been
detected, the clip time is used.

A small fallback in Medal's window also watches newly created clips and names any that are still Untitled. That covers
a changed recorder message or a path the native hook cannot reach.

The plugin does not rename existing clips, and it leaves a title that Medal or another plugin already set.

## Why it uses native code

The title has to exist before Medal inserts the clip: Medal creates the clip's remote content record from the title at
insert time, so renaming afterwards is too late for an auto-uploaded clip. Medal's window cannot reach the recorder's
local WebSocket message, so the plugin needs a small native hook in Medal's main process.

Because it has native code, MedalMod asks you to restart Medal once after switching the plugin on.

## Requirements

- Linux with Medal and medaltv-linux's recorder.
- `ffprobe` only when the template uses `{resolution}`. medaltv-linux already installs and uses ffmpeg.

## Troubleshooting

- **New clips are still Untitled.** Check that the plugin is on and Medal was restarted after enabling it. Existing
  clips are not renamed.
- **The game name is missing.** Medal has to detect the game for `{game_name}`. If it does not, the plugin uses the
  process name or the configured fallback.
- **A token stays as `{something}`.** The token is not recognised; check the spelling in the table above.
- **The name is too long.** Titles are capped at 200 characters.

## Privacy

The plugin does not use the network. It reads Medal's local `store/user.json` for your display name and id, the local
recorder settings for the current recording mode, and keeps a counter file in MedalMod's data folder when
`{counter}` is used. Nothing leaves your PC.
