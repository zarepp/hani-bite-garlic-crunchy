# Database migrations

Apply the files in this folder in numeric order. Each is idempotent (safe to re-run) and a single `DO` statement, so it also works in SQL editors that limit statements per execution. Never edit an applied migration; add the next number instead.

```sh
for f in db/migrations/*.sql; do psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f "$f"; done
```

| File | Purpose |
|---|---|
| `001_initial_schema.sql` | Orders, order items, email jobs, prices and shop settings. |
| `002_combo_promotions.sql` | Promotional price and free-delivery columns, and the combo product row. |
