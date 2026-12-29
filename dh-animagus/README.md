# dh-animagus

Animagus transformation, winged flight, and Patronus summoning resource for ArcaneMP 1.20.0. Includes an open leather-bound grimoire UI (`dist/index.html`) with form filters, scale control, registration, flight controls, and Patronus presets.

## Preview

[Watch Animagus Preview Video (MP4)](https://cdn.discordapp.com/attachments/1587397780572348566/1587397782883537048/2026-12-29_16-08-46.mp4?ex=6b34cae3&is=6b337963&hm=7dc0e2917f91ff7f55c6beb10f5c63f6dd20393c770f7e48275d8265b9c5e837&)

## Features

- 20 preconfigured animal form aliases in `config.json` (ground and winged forms).
- Native ArcaneMP `player.setAnimalForm` transformations with layered Hogwarts Legacy VFX and sound effects.
- Winged flight mode (`WASD` to steer, `Space` to ascend, `Ctrl` to descend) with hover hold while the UI is open.
- Safe landing and movement reset: uses `LocalPlayer.anchor`/`releaseAnchor` on land and native `player.teleport` with `snapToGround: true` when reverting after a flight to prevent stuck falling or jump-launch issues.
- Patronus summoning (`stag`, `rabbit`, `wolf`) with glow material, spawn/end VFX, and ground-following motion.
- Standalone by default: stores registry data in `data/dh-animagus.json`, or automatically migrates to MySQL (`dh_animagus_registry`) if `dh-mysql` is available.

## Commands

| Command | Description |
| --- | --- |
| `/animagus` | Opens the Animagus Grimoire UI. |
| `/animagus set <form> [size] [color]` | Registers your Animagus form. |
| `/animagus fly` | Toggles flight when in a winged form. |
| `/animagus off` / `/animagus revert` | Reverts to human form. |
| `/animagus list` | Prints available quick aliases and usage. |
| `/animagustest <form\|off> [size] [color]` | Transforms immediately without cooldown. |
| `/patronus [preset]` | Summons your bound or specified Patronus. |
| `/patronustest [preset]` | Summons a Patronus immediately without cooldown. |

## Exports

- `setAnimagusForm(player, form, opts)`
- `getAnimagusForm(player)`
- `revertPlayer(player)`
- `summonPatronus(player, key, opts)`

## Configuration

Edit `config.json` to adjust:

- `cooldownMs`, `patronusCooldownMs`, `disableDamageInForm`
- `transformLeadMs`, `revertClipDelayMs`, `flightSpeedCmPerSec`
- `sound`, `animations`, and `vfx` asset paths
- `aliases` (species, look, default size, optional icon URL or local asset)
- `patronus` presets (mesh, animation, scale, speed, ttl, yawOffset)

## Storage

- Standalone fallback: `data/dh-animagus.json` (relative to server working directory)
- Optional MySQL table (auto-migrated when `dh-mysql` is running): `dh_animagus_registry`

## License

MIT
