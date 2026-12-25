# POPIS: rules for AI agents
- UI text is Serbian (Latin), short and plain. Code, API keys and JSON are English.
- Never invent business rules. Decisions made by Nenad override documents.
- Authorization is enforced on the server for every route; scope every query by company_id. Add a negative test (company A cannot reach company B) for every new route.
- Never silently discard locally entered quantities. Phone entries are written to IndexedDB first and removed only after a server snapshot that contains them is saved. Rejected entries stay visible.
- Count history uses snapshots (count_items); catalog changes must not alter it. A new entry replaces the old quantity, it never adds.
- Shortage/surplus is visible to OWNER only. Only OWNER and SUPER_ADMIN lock a count.
- Never commit secrets or log passwords and tokens.
- Schema changes: add a new file in server/migrations, never edit an applied one. Keep SQL compatible with PostgreSQL 10+.
- Before finishing: npm run typecheck && npm test && npm run build.
