# dh-progressbar

Compact parchment progress bar positioned above the bottom HUD for ArcaneMP 1.20.0. Reusable from any server or client resource via exports, with `X` key cancellation and automatic animation cleanup.

## Features

- Lightweight WebView progress bar using bundled UI art (`dist/uihud/`).
- Press `X` to cancel an active progress bar (fires `onCancel` on the server and stops the active emote/clip).
- Optional `config.json` for category defaults (`clothingMs`, `potionMs`, `foodMs`, `spellScrollMs`) and per-item durations.
- Standalone with zero database or core dependencies.

## Server Exports

| Export | Description |
| --- | --- |
| `start(player, options)` | Starts a progress bar (`id`, `label`, `durationMs`, `onComplete`, `onCancel`). |
| `stop(player)` | Cancels and closes the player's active progress bar. |
| `getDuration(itemId, category)` | Returns configured duration in ms for a category or item id. |

Example:

```js
const pb = Imports.get("dh-progressbar");
pb.start(player, {
  label: "Drinking Potion...",
  durationMs: pb.getDuration("HealthPotion", "potion"),
  onComplete: () => {
    // apply effect
  },
  onCancel: () => {
    // cancelled by player (X) or stop()
  }
});
```

## Client Exports

- `start(options)` (`id`, `label`, `durationMs`)
- `stop()`
- `isActive()`

## Optional Configuration

Create `config.json` in the resource root to override defaults:

```json
{
  "defaults": {
    "clothingMs": 1100,
    "potionMs": 1800,
    "foodMs": 1800,
    "spellScrollMs": 2000
  },
  "items": {}
}
```

## License

MIT
