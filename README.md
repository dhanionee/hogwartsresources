# ArcaneMP Hogwarts RP Resources

Standalone JavaScript resources for ArcaneMP 1.20.0 (Hogwarts Legacy multiplayer).

## Included Resources

Click **Download** on any row to grab just that resource as a `.zip` without cloning the whole repository.

| Resource | Description | Storage | Download |
| --- | --- | --- | --- |
| [dh-animagus](./dh-animagus/README.md) | Animagus transformation grimoire, winged flight, and Patronus summoning using native animal forms and Hogwarts Legacy VFX. | Standalone JSON (`data/dh-animagus.json`) or optional MySQL (`dh-mysql`). | [dh-animagus.zip](https://github.com/dhanionee/hogwartsresources/releases/latest/download/dh-animagus.zip) |
| [dh-newspaper](./dh-newspaper/README.md) | The Daily Prophet broadsheet with moving-photo support (`.mp4`, `.webm`, `.gif`, image), Wanted Posters, prop, and read animation. | Standalone JSON (`data/dh-newspaper.json`) or optional MySQL (`dh-mysql`). | [dh-newspaper.zip](https://github.com/dhanionee/hogwartsresources/releases/latest/download/dh-newspaper.zip) |
| [dh-progressbar](./dh-progressbar/README.md) | Compact parchment progress bar above the bottom HUD, reusable via server/client exports with `X` cancellation. | None (optional `config.json`). | [dh-progressbar.zip](https://github.com/dhanionee/hogwartsresources/releases/latest/download/dh-progressbar.zip) |
| [dh-sortinghat](./dh-sortinghat/README.md) | Great Hall Sorting Hat ceremony with Sorting Stool, head-attached Sorting Hat, voiceovers, and robe house sync. | Standalone JSON (`data/dh-sortinghat.json`) or optional MySQL (`dh-mysql`). | [dh-sortinghat.zip](https://github.com/dhanionee/hogwartsresources/releases/latest/download/dh-sortinghat.zip) |
| [dh-mysql](./dh-mysql/README.md) | Adapter exposing the `mysql` resource (`db` export) through the `dh-mysql` query/scalar/update/transaction/migrate API. | MySQL (`mysql` resource). | [dh-mysql.zip](https://github.com/dhanionee/hogwartsresources/releases/latest/download/dh-mysql.zip) |

## Installation

1. Click the `.zip` download link for the resource(s) you want (or browse the [Releases page](https://github.com/dhanionee/hogwartsresources/releases/latest)).
2. Extract the folder(s) into your server's `resources/` directory.
3. Add them to your server resource start list or run `ensure dh-animagus`, `ensure dh-newspaper`, `ensure dh-progressbar`, `ensure dh-sortinghat`, and (optional) `ensure dh-mysql` in the server console.
4. No database setup is required. If `dh-mysql` is installed and ready, resources automatically migrate and use MySQL; otherwise they fall back to JSON files under `data/`.

## Requirements

- ArcaneMP Server 1.20.0+
- Works standalone with no core framework required.
- Optional: `dh-mysql` (MySQL persistence), `dh-notify` (toast notifications), `hmp-core` or `dh-core` (character/account owner key scoping for `dh-animagus`).

## License

MIT
