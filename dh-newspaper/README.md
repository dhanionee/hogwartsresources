# dh-newspaper

The Daily Prophet interactive broadsheet resource for ArcaneMP 1.20.0. Players can browse printed editions, view Wanted Posters with moving photos (`.mp4`, `.webm`, `.gif`, or static images), and publish new editions directly from the in-game UI.

## Preview

![The Daily Prophet Preview 1](https://media.discordapp.net/attachments/1587403803622383676/1587403804012318771/Screenshot_2026-12-29_163413.png?ex=6b34d07f&is=6b337eff&hm=287f3be45a65626af4faa1b42f4a5abcdedd1f228d25b035ca848ab4c01dbb66&format=webp&quality=lossless)

![The Daily Prophet Preview 2](https://media.discordapp.net/attachments/1587403803622383676/1587403804523896942/Screenshot_2026-12-29_163002.png?ex=6b34d07f&is=6b337eff&hm=d28f99b4f325ee9823cc5f5760e71e57218f21a5652e052d2929345f6623944c&format=webp&quality=lossless)

![The Daily Prophet Preview 3](https://cdn.discordapp.com/attachments/1587403803622383676/1587403804960235682/Screenshot_2026-12-29_163359.png?ex=6b34d07f&is=6b337eff&hm=a8e275a594992b8c605568157552f75be09054a1d4f85c6d904364e028c71c65&)

## Features

- Two-page vintage broadsheet UI (`dist/index.html`) backed by custom parchment spread art (`dist/img/prophet_bg.png`) and woodcut emblem (`dist/img/prophet-emblem.svg`).
- Supports `Article` editions and `Wanted Poster` notices with optional moving photo URLs.
- Equips the native newspaper prop (`SM_HW_Newspaper_A`) in `RightHand`, plays the reading animation, and triggers the open sound effect while reading.
- Standalone by default: stores editions in `data/dh-newspaper.json`, or automatically migrates to MySQL (`dh_newspaper_issues`) if `dh-mysql` is available.

## Commands

| Command | Description |
| --- | --- |
| `/prophet` | Opens The Daily Prophet UI. |
| `/newspaper` | Alias for `/prophet`. |
| `/koran` | Alias for `/prophet`. |
| `/prophettest` | Alias for `/prophet`. |

## Exports

- `publishIssue(data, author)`
- `listIssues()`

## Configuration

Edit `config.json` to adjust:

- `allowAnyonePublish`: set `false` to restrict publishing to admins (`player.isAdmin` / `player.admin`).
- `maxIssues`: maximum number of stored editions.
- `readAnim`: animation sequence played while the broadsheet is open.
- `prop`: enable toggle, mesh path, socket name, and offset/scale.
- `sound`: sound bank and open sound event.

## Storage

- Standalone fallback: `data/dh-newspaper.json` (relative to server working directory)
- Optional MySQL table (auto-migrated when `dh-mysql` is running): `dh_newspaper_issues`

## License

MIT
