# dh-sortinghat

Standalone Great Hall Sorting Hat ceremony resource for ArcaneMP 1.20.0. Places the native Hogwarts Legacy 4-legged Sorting Stool (`SK_SortingStool`) with the resting Sorting Hat (`SK_SortingHat`) on the Great Hall dais, seats the student on the stool, attaches the Sorting Hat directly to the student's `head` bone during the voiced 7-question quiz, transforms their robes to their assigned House, and stands them up to celebrate.

## Features

- **Native Great Hall Sorting Stool & Resting Hat**: Spawns `/Game/RiggedObjects/Props/SortingStool/SK_SortingStool.SK_SortingStool` on the Great Hall dais with `SK_SortingHat` resting on top whenever the stool is unoccupied.
- **Head-Bone Sorting Hat Attachment**: Moves the Sorting Hat onto the student's `head` bone (`player.setCosmetic` with `player.equipProp` fallback) while automatically stowing their wand, lowering any raised hood, and restoring existing headwear after the ceremony.
- **Stool Seating & Bone-Tracked Camera**: Seats the student cleanly on `SK_SortingStool` via `player.attachTo` (`Hu_Stn_Sit_Stool_Loop_anm`, with client `LocalPlayer.anchor` fallback) and frames a 3-stage cinematic camera using `LocalPlayer.getBonePosition("head")` (quiz → close-up deliberation → standing celebration).
- **Voiced Bilingual UI (EN / ID)**: Bundled Sorting Hat voice lines (`intro.wav`, `intro2.wav`, `thinking.wav`, and all 4 House announcements), subtitles, house crests, and server-authoritative shuffled 7-question scoring.
- **100% Standalone**: Works out of the box with native `[F] Sit on Sorting Stool` floating world prompt, native chat announcements, and JSON persistence (`data/dh-sortinghat.json`). Automatically integrates with optional `dh-mysql`, `dh-target`, `dh-notify`, `dh-chat`, and `dh-core` / `hmp-core` when present.

## Commands

| Command | Permission | Description |
| --- | --- | --- |
| `/sortinghat` | Everyone | Starts the Sorting Ceremony (or re-sorts if admin / `allowPlayerResort: true`). |
| `/resort` | Admin | Re-runs the Sorting Ceremony for an already-sorted player. |
| `/stoolhere` | Admin | Moves the permanent Great Hall Sorting Stool to your current position & facing and saves config. |
| `/hattune <x> <y> <z> <pitch> <yaw> <roll> [scale] [save]` | Admin | Live-tunes the Sorting Hat offset on the `head` bone (`save` writes to config). |
| `/stooltune <x> <y> <z> <yaw> [offsetZ] [save]` | Admin | Live-tunes the seated offset on `SK_SortingStool` (`save` writes to config). |

## Server Exports

| Export | Description |
| --- | --- |
| `openFor(player, allowResort)` | Starts the Sorting Hat ceremony for `player`. |
| `getHouse(player)` | Returns `"Gryffindor"`, `"Hufflepuff"`, `"Ravenclaw"`, `"Slytherin"`, or `"Unaffiliated"`. |
| `setHouse(player, house)` | Assigns and persists `house` for `player` and updates their robes immediately. |
| `isSorted(player)` | Returns `true` if `player` has already been sorted into one of the four Houses. |

## Configuration

Edit `config.json` (or optional `data/dh-sortinghat.js` override):

- `allowPlayerResort` (`false` by default) — allow sorted players to re-sort without admin permission.
- `interactKey` (`"f"` by default) — key used for the standalone Great Hall stool prompt when `dh-target` is not installed.
- `admins` — array of nicknames or player IDs granted admin commands in standalone mode.
- `seat` — Great Hall dais coordinates (`x`, `y`, `z`, `yaw`, `targetDistance`).
- `stool` & `hat` — mesh paths and bone/seat offsets.

## Storage

- Standalone default: `data/dh-sortinghat.json`
- Optional MySQL table (auto-migrated when `dh-mysql` is running): `dh_sortinghat_registry`

## License

MIT
