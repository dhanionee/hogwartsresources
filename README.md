# ArcaneMP Hogwarts RP Resources

Standalone JavaScript resources for ArcaneMP 1.20.0 (Hogwarts Legacy multiplayer).

## Included Resources

| Resource | Description | Storage |
| --- | --- | --- |
| [dh-animagus](./dh-animagus/README.md) | Animagus transformation grimoire, winged flight, and Patronus summoning using native animal forms and Hogwarts Legacy VFX. | Standalone JSON (`data/dh-animagus.json`) or optional MySQL (`dh-mysql`). |
| [dh-newspaper](./dh-newspaper/README.md) | The Daily Prophet broadsheet with moving-photo support (`.mp4`, `.webm`, `.gif`, image), Wanted Posters, prop, and read animation. | Standalone JSON (`data/dh-newspaper.json`) or optional MySQL (`dh-mysql`). |
| [dh-progressbar](./dh-progressbar/README.md) | Compact parchment progress bar above the bottom HUD, reusable via server/client exports with `X` cancellation. | None (optional `config.json`). |
| [dh-sortinghat](./dh-sortinghat/README.md) | Great Hall Sorting Hat ceremony with native `SK_SortingStool`, head-attached `SK_SortingHat`, voiceovers, and robe house sync. | Standalone JSON (`data/dh-sortinghat.json`) or optional MySQL (`dh-mysql`). |
| [dh-mysql](./dh-mysql/README.md) | Adapter exposing the `mysql` resource (`db` export) through the `dh-mysql` query/scalar/update/transaction/migrate API. | MySQL (`mysql` resource). |

## Installation

1. Copy the desired resource folder(s) into your server's `resources/` directory.
2. Add them to your server resource start list or run `ensure dh-animagus`, `ensure dh-newspaper`, and `ensure dh-progressbar` in the server console.
3. No database setup is required. If `dh-mysql` is installed and ready, both resources automatically migrate and use MySQL; otherwise they fall back to JSON files under `data/`.

## Requirements

- ArcaneMP Server 1.20.0+
- Works standalone with no core framework required.
- Optional: `dh-mysql` (MySQL persistence), `dh-notify` (toast notifications), `hmp-core` or `dh-core` (character/account owner key scoping for `dh-animagus`).

## License

MIT
