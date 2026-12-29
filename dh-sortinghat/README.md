# dh-sortinghat

Standalone Great Hall Sorting Hat ceremony resource for ArcaneMP 1.20.0. Places the Sorting Stool and resting Sorting Hat on the Great Hall dais, seats the student, attaches the Sorting Hat to the student's head during the voiced 7-question quiz, updates their house robes, and plays a celebration animation at the end.

## Features

- **Great Hall Sorting Stool & Resting Hat**: Spawns the Sorting Stool with the Sorting Hat resting on top whenever unoccupied.
- **Head-Attached Sorting Hat**: Moves the Sorting Hat onto the student's head during the ceremony while automatically stowing their wand, lowering any raised hood, and restoring previous headwear afterward.
- **Seated Ceremony & Camera**: Seats the student on the stool with a 3-stage cinematic camera (quiz, deliberation close-up, and standing celebration).
- **Voiced Bilingual UI (EN / ID)**: Includes Sorting Hat voice lines, subtitles, house crests, and server-authoritative shuffled 7-question scoring.
- **Standalone**: Works out of the box with a built-in `[F]` world prompt, chat announcements, and JSON storage. Automatically integrates with optional `dh-mysql`, `dh-target`, `dh-notify`, `dh-chat`, and `dh-core` / `hmp-core` when present.

## Commands

| Command | Permission | Description |
| --- | --- | --- |
| `/sortinghat` | Everyone | Starts the Sorting Ceremony (or re-sorts if admin / `allowPlayerResort: true`). |
| `/resort` | Admin | Re-runs the Sorting Ceremony for an already-sorted player. |
| `/stoolhere` | Admin | Moves the permanent Sorting Stool to your current position & facing and saves config. |
| `/hattune <x> <y> <z> <pitch> <yaw> <roll> [scale] [save]` | Admin | Live-tunes the Sorting Hat position on the head (`save` writes to config). |
| `/stooltune <x> <y> <z> <yaw> [offsetZ] [save]` | Admin | Live-tunes the seated position on the stool (`save` writes to config). |

## Server Exports

| Export | Description |
| --- | --- |
| `openFor(player, allowResort)` | Starts the Sorting Hat ceremony for `player`. |
| `getHouse(player)` | Returns `"Gryffindor"`, `"Hufflepuff"`, `"Ravenclaw"`, `"Slytherin"`, or `"Unaffiliated"`. |
| `setHouse(player, house)` | Assigns and persists `house` for `player` and updates their robes immediately. |
| `isSorted(player)` | Returns `true` if `player` has already been sorted into one of the four Houses. |

## Configuration

Edit `config.json`:

- `allowPlayerResort` (`false` by default) — allow sorted players to re-sort without admin permission.
- `interactKey` (`"f"` by default) — key used for the standalone stool prompt.
- `admins` — array of nicknames or player IDs granted admin commands in standalone mode.
- `seat` — Great Hall dais coordinates (`x`, `y`, `z`, `yaw`, `targetDistance`).
- `stool` & `hat` — positioning and rotation offsets.

## Storage

- Standalone default: `data/dh-sortinghat.json`
- Optional MySQL table (auto-migrated when `dh-mysql` is running): `dh_sortinghat_registry`

## License

MIT
