# dh-newspaper

The Daily Prophet interactive broadsheet resource for ArcaneMP 1.20.0. Players can browse printed editions, view Wanted Posters with moving photos (`.mp4`, `.webm`, `.gif`, or static images), and publish new editions directly from the in-game UI.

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
