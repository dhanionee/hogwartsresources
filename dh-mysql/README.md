# dh-mysql

MySQL adapter resource for ArcaneMP 1.20.0 that exposes the underlying `mysql` resource export (`db`) through the `dh-mysql` API surface.

## Exports

| Export | Description |
| --- | --- |
| `query(sql, params)` | Runs a query and returns matching rows. |
| `scalar(sql, params)` | Runs a query and returns the first column of the first row (or `null`). |
| `update(sql, params)` | Runs an insert/update/delete statement and returns `affectedRows`. |
| `transaction(fn)` | Runs `fn(tx)` inside a database transaction (`tx.query`, `tx.scalar`, `tx.update`). |
| `migrate(owner, migrations)` | Ensures `dh_migrations` and `dh_characters` exist and applies unapplied versioned migrations. |

## Requirements

- ArcaneMP Server 1.20.0+
- `mysql` resource (`>=1.0.0`) exporting `db`

## License

MIT
