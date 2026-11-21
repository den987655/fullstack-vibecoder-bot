# AGENTS.md

Guidance for AI coding agents working in this repository. This is the single
source of project rules; `CLAUDE.md` only imports this file.

## What this is

Lesson 02 of a course repo (`fullstack-vibecoder-02/`, each lesson a self-contained
folder). This lesson is one working vertical slice: a Telegram bot writes client
messages into Supabase, and a React panel reads the conversations back.

**`02-lesson/` is the main folder of the repository — all work happens here.**
New code, schema changes, docs and scripts go under `02-lesson/` unless the task
explicitly names another folder. `01-lesson/` is a finished earlier lesson, kept as
reference only: do not edit it, and do not copy its structure or code here.

```
Telegram  ──POST──▶  telegram-webhook (Edge Function)  ──▶  Postgres
                                                              clients / messages
managers-panel (Vite/React)  ──fetch──▶  clients, messages (Edge Functions)  ──▶  Postgres
Claude Code (MCP client)  ──MCP/HTTP──▶  mcp (Edge Function)  ──▶  Postgres articles
```

Three pieces, four directories:

| Directory | What it is |
| --- | --- |
| `supabase/functions/` | Deno Edge Functions — the only backend |
| `supabase/migrations/` | Supabase migrations — **the** home for every schema change |
| `managers-panel/` | Vite + React 19 read-only panel (has its own `CLAUDE.md`) |
| `sql/` | One-shot data backfills, hand-run once — **no DDL here** |

`*.js` at the root (`one-to-many.js`, `many-to-many.js`, `messages.js`) are lesson
scratchpads about data normalization. They redeclare the same `const` several
times on purpose, to show successive modelling steps — they are not modules, are
never executed, and must not be "fixed".

## Documentation

- The documentation map is `docs/INDEX.md` — scan it before searching docs manually.
- Every `.md`/`.puml` doc carries metadata (YAML frontmatter / `'` comment header).
- Rule: creating, editing, or deleting any documentation file requires updating its
  metadata (`last_reviewed` at minimum) and its entry in `docs/INDEX.md` in the same
  change. A doc change without an index update is incomplete. Use `/in-docs-write`.

## Commands

Backend, from this directory:

```bash
npm run deploy          # supabase functions deploy --use-api  (deploys ALL functions)
npm run db-push-dry     # the pending migration list, applies nothing
npm run db-push         # apply pending migrations to the linked project
npm run set-webhook     # the interactive webhook script (see Secrets below)
npx supabase functions logs telegram-webhook
npx supabase link --project-ref <ref>     # if supabase/.temp/project-ref is missing
npx supabase migration new <name>         # start a schema change (see Database below)
```

The Supabase CLI is a local devDependency — always reach it via `npx supabase`
or `node_modules/.bin/supabase`, never a global install. If `node_modules/` is
missing, run `npm install` first: otherwise `npx supabase` fetches the latest
CLI and `npm run` falls through to whatever global binary is on `PATH`.

Type-check a function (there is no other gate for the backend):

```bash
cd supabase/functions/<name> && deno check --config deno.json --no-lock index.ts
```

Frontend, from `managers-panel/`:

```bash
npm run dev         # Vite dev server
npm run build       # tsc -b && vite build   ← the gate before reporting done
npm run typecheck   # types only
```

There are no tests and no linter in either package.

## Backend architecture

### Three layers

**Binding for every new or changed endpoint and MCP tool.** Backend code is
split into three layers, wired by **plain imports** — no dependency injection:
the function imports the use cases it calls, a use case imports the repositories
(and adapters) it needs. No constructors taking dependencies, no composition
root, no interfaces "for testability".

```
supabase/functions/<name>/index.ts  (+ modules/<module>/mcp/*.tool.ts)   presentation
  └─ import modules/<module>/application/<verb>-<noun>.use-case.ts        application
       └─ import ../adapters/<noun>.repository.ts                         adapters
            └─ import ../../supabase-admin.ts
```

| Layer | Where | Owns | Must not contain |
| --- | --- | --- | --- |
| Presentation | `supabase/functions/<name>/index.ts`; MCP tools in `modules/<module>/mcp/` | the transport: auth guard, parsing and validating input (zod), calling **one** use case per operation (HTTP route or MCP tool), mapping the result or error to the response | supabase-js queries, `ctx.supabaseAdmin` data access, business rules |
| Application | `supabase/modules/<module>/application/<verb>-<noun>.use-case.ts` | one use case per file, exported as an object `<verb><Noun>UseCase` with a single method `execute(input)`; business rules, order of steps, domain errors (`ArticleNotFoundError`) | supabase-js, SQL/PostgREST syntax, column names, `Request`/`Response`, MCP types |
| Adapters | `supabase/modules/<module>/adapters/`: repositories `<noun>.repository.ts` and adapters for external services (`gte-small.embedder.ts`) | everything Postgres-specific: table and column names, `select` lists, PostgREST filter syntax and escaping, `rpc` calls, pgvector serialization, naive-UTC timestamps; mapping rows to the module's types. Exported as an object (`articlesRepository`) | business rules, deciding what a missing row means |

Rules:

- Imports go only downward: presentation → application → adapters. A
  function never imports a repository; a repository never imports a use case.
- Repositories use the shared `supabaseAdmin` from `modules/supabase-admin.ts`
  (`createAdminClient()` from `@supabase/server/core` — the same RLS-bypassing
  client and env as `ctx.supabaseAdmin`). Do not pass a client around.
- A repository returns plain typed objects (camelCase module types), never raw
  rows or the supabase-js `{ data, error }`; a DB error is thrown. "Not found" is
  `null`; the use case decides whether that is an error.
- Module types shared by the layers (`Article`, domain errors, small pure
  helpers) live in `modules/<module>/<module-singular>.ts`.
- Long-lived resources (the admin client, an embedding session) are created once
  at module level, not per request.
- `modules/` lives in `supabase/modules/`, outside `supabase/functions/`, so it is
  never a function (no `index.ts`; see "Where things live"). Functions reach it
  with `../../modules/...`. Its bare imports resolve through the importing function's `deno.json` — every function that
  imports `modules` code needs `@supabase/server/` (for `/core`) and whatever
  else that code imports.
- Reference implementation: `supabase/functions/mcp` with
  `supabase/modules/articles/`.
- `clients` and `messages` (the panel's read functions) predate this rule and
  still query inside `index.ts`. Move a function into layers when you change its
  data access; do not add new queries to their handlers. `telegram-webhook` is
  already layered: `modules/clients/`.

### Where things live: naming and location

Directory names are the layer names; file suffixes say what a file is. The
layout (reference: `modules/articles/`):

```
supabase/
  functions/
    <name>/                    one folder per deployed function: index.ts, deno.json
      index.ts                 Edge Function entry — transport/auth only
  modules/                     shared code, a sibling of functions/, never deployed
    supabase-admin.ts          cross-module infrastructure, directly in modules/
    <module>/                  plural noun of the table/domain: articles
      <module-singular>.ts     module types, domain errors, pure helpers (article.ts)
      application/             <verb>-<noun>.use-case.ts
      adapters/                <noun>.repository.ts, <service>.<role>.ts (gte-small.embedder.ts)
      mcp/                     MCP presentation: <module>.server.ts, <verb>-<noun>.tool.ts
```

- **A folder is a layer, a suffix is a role.** `application/` holds only
  `*.use-case.ts`; `adapters/` holds only `*.repository.ts` and external-service
  adapters named `<service>.<role>.ts`; `mcp/` holds only `*.tool.ts`, the
  `*.server.ts` that registers them and their tool-only helper. A file's
  suffix must match its folder.
- **An adapter to an HTTP API is an `http-client`.** A file that talks to an
  external service over HTTP (OpenAI, the Telegram Bot API) is named
  `<service>.http-client.ts` and exports `<service>HttpClient`
  (`openai.http-client.ts` → `openaiHttpClient`, `telegram.http-client.ts` →
  `telegramHttpClient`). Other roles (`gte-small.embedder.ts`, a local model) keep
  their own `<service>.<role>.ts` name; do not use vague roles such as
  `responder` or `messenger` for an HTTP API.
- **Presentation is split by transport.** What a function must own to be
  deployed — `index.ts`, `deno.json`, the auth guard — stays in
  `functions/<name>/`. Transport code that belongs to one domain (the MCP
  tools of `articles`) lives in that module's `<transport>/` folder
  (`modules/articles/mcp/`), and `index.ts` only wires it in. HTTP routes
  stay in `functions/<name>/index.ts` until a function has enough of them to
  deserve the same split.
- **A function folder is deployable, a module folder is not.** `modules/` has
  no `index.ts` and a function never lives in it, because a function must be
  its own folder under `functions/` with a `[functions.<name>]` block in
  `config.toml`. `modules/` sits next to `functions/`, not inside it. Do not give
  `modules/` or any folder in it an `index.ts`.
- **One module per domain, named for the domain, plural** (`articles`, later
  `clients`): its layers sit side by side inside it. Do not create top-level
  `application/` or `adapters/` folders under `functions/` or `modules/` that mix
  modules.
- **Cross-module infrastructure goes directly in `modules/`**, not into any one
  module (`supabase-admin.ts`). A module imports from another module only
  through its application layer, never its adapters.
- **File names are kebab-case and mirror the exported name:**
  `create-article.use-case.ts` → `createArticleUseCase`,
  `articles.repository.ts` → `articlesRepository`,
  `create-article.tool.ts` → `registerCreateArticleTool`. An MCP tool's file is
  named after the tool (`create_article` → `create-article.tool.ts`).
- **Relative imports with `.ts`, and only along the layer arrows.** Inside a
  module, `mcp/` and `application/` import siblings as `../application/...`,
  `../adapters/...`; a function reaches a module as
  `../../modules/<module>/<layer>/...`.

### Function shape and auth

Every function's presentation layer is the same shape — a default export whose
`fetch` is wrapped in `withSupabase` from `npm:@supabase/server`:

```ts
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => { ... }),
};
```

- Data access goes through the RLS-bypassing service client — `supabaseAdmin`
  from `modules/supabase-admin.ts` in repositories (`ctx.supabaseAdmin` in the
  older handlers): any signed-in user may read every row, and no RLS policy is
  keyed on `auth.uid()`.
- **The panel's functions (`clients`, `messages`) use `auth: "user"`.**
  `withSupabase` verifies the `Authorization: Bearer <access token>` JWT against
  the project JWKS (`SUPABASE_JWKS`, provided by the platform) and answers 401
  itself — missing header, an API key instead of a JWT, or an invalid/expired
  token — before the handler runs (`docs/adr/0004`). `verify_jwt = false` stays
  in `config.toml`: the check happens inside the function, not at the platform
  gateway. `withSupabase` also supplies the CORS headers.
- `telegram-webhook` stays `auth: "none"` — Telegram has no user JWT; it is
  guarded by `TELEGRAM_WEBHOOK_SECRET` instead.
- `mcp` is `auth: "none"` too — an MCP server (Claude Code edits `articles`
  through it) guarded by `Authorization: Bearer <MCP_TOKEN>`; it is the only
  writer of article text and stores the embedding in the same update
  (`docs/rag/implementation-plan.md`).
- The panel's functions return table rows verbatim (`select("*")`), so response
  shapes are whatever the migrations in `supabase/migrations/` have built up
  (snapshotted for reference in `sql/tables.sql`) — `managers-panel`'s
  `model/types.ts` mirrors it by hand. A column change is a migration *and* a
  `types.ts` edit, together.
- Runtime globals the bundled types don't declare (`EdgeRuntime`, `Supabase.ai`)
  are read through `globalThis` with a local type, not `declare global`.

### Adding an endpoint

A new function is not picked up until all four exist:

1. `supabase/functions/<name>/index.ts` — the `withSupabase` handler, presentation
   only (see Three layers).
2. `supabase/functions/<name>/deno.json` — import map; copy `mcp/deno.json` when
   the function imports `modules` code.
3. A `[functions.<name>]` block in `supabase/config.toml` with `enabled`,
   `verify_jwt = false`, `import_map`, `entrypoint`.
   A function the panel calls uses `withSupabase({ auth: "user" })`; use
   `"none"` only for a caller that cannot hold a user JWT, and guard it some
   other way.
4. `npm run deploy`.

For each operation the endpoint exposes:

1. A repository method in `modules/<module>/adapters/<noun>.repository.ts` for every
   new query (create the repository if the table has none).
2. A use case `modules/<module>/application/<verb>-<noun>.use-case.ts` exporting
   `<verb><Noun>UseCase = { execute(input) }`, importing that repository.
3. The handler or tool in `index.ts`: validate input, call `execute`, map the result.
4. `deno check --config deno.json --no-lock index.ts` from the function folder.

Then consume it from the panel through `functionsGet` in
`managers-panel/src/shared/api` — never by adding `@supabase/supabase-js` to the
client.

### Adding an MCP tool

The MCP server lives in the module, `supabase/modules/articles/mcp/`;
`functions/mcp/index.ts` is only the Edge Function entry (token check). Each tool
is its own file named after the tool in kebab-case: `<verb>-<noun>.tool.ts`
exporting `register<Verb><Noun>Tool(server)`; `articles.server.ts`
(`createArticlesMcpServer`) only calls these. A new tool:

1. Repository method and use case exactly as for an endpoint (above).
2. In the new `.tool.ts`: `server.registerTool(name, { description, inputSchema: z.object(...), annotations }, handler)`:
   - `name` is `snake_case` `<verb>_<noun>` (`update_article`);
   - `description` is written for the model calling it — what it does and any
     limits (wildcards, one-topic articles);
   - `annotations`: `readOnlyHint: true` for reads, `destructiveHint: true` for
     deletes, `idempotentHint: true` where it applies;
   - the handler is one line: `async (input) => json(await <useCase>.execute(input))`.
   Errors are thrown from the use case; the MCP SDK turns them into `isError` results.
3. Never return `embedding` or other internal columns — the repository's
   `select` list decides what leaves the database.
4. `deno check`, then `npm run deploy`; Claude Code sees the new tool after it
   reconnects.

The client side is `.mcp.json` (server `articles`), committed: its
`Authorization` header is `Bearer ${ARTICLES_MCP_TOKEN}`, expanded by Claude
Code from the developer's environment. Never write the token value into
`.mcp.json` or any other tracked file.

### Database

Schema changes are **Supabase migrations**. A DDL change (new table, new column,
index, constraint, trigger, RLS policy) goes in `supabase/migrations/` and is
applied with the CLI — never typed by hand into the SQL editor:

```bash
npx supabase migration new <name>    # creates <YYYYMMDDHHMMSS>_<name>.sql — always
                                     # generate the file, never name it by hand
npm run db-push-dry                  # the pending list, applies nothing
npm run db-push                      # applies pending migrations to the linked project
npx supabase migration list --linked # compare local files against remote history
```

Migration conventions:

- The timestamp prefix is the version and ordering key (`<digits>_<name>.sql`),
  so files are applied in filename order. Never renumber or edit a migration
  that has already been pushed — remote history is tracked in
  `supabase_migrations.schema_migrations`, and a changed file will not re-run.
  Correct it with a new migration instead.
- **No `BEGIN`/`COMMIT` inside a migration** — `db push` already runs each file
  in its own transaction.
- Forward-only: this lesson keeps no `down` migrations.
- Prefer `timestamptz` for new timestamp columns, and let a `before update`
  trigger maintain any `updated_at` so a caller cannot leave it stale or forge
  it (`public.set_updated_at()` already exists — reuse it).
- New tables get `enable row level security` with no policies. Edge Functions
  reach the data through the service client, which bypasses RLS, so this only
  closes the auto-generated REST API to the anon key.

`sql/` is **only** for one-shot data backfills, hand-run once in the Supabase SQL
editor and kept as a historical record — not for DDL and not re-runnable.
`sql/01-*`/`sql/02-*` are the already-run backfill that introduced `clients` and
linked existing `messages` to it.

`sql/tables.sql` is a convenience snapshot of the schema that
`managers-panel/src/.../model/types.ts` mirrors by hand; it is documentation, not
the applied artifact. The migrations are what actually ran. Keep it in step when
a migration changes a table, or drop it in favour of `npx supabase db pull`.

History gotcha: `clients` and `messages` predate migrations — they were created
by hand, so no migration file describes them and `db reset` would not rebuild
them. Baseline them with `npx supabase db pull` before relying on a from-scratch
rebuild.

Schema gotcha: `clients.last_message_at` is `timestamp **without** time zone`
while `created_at` is `timestamptz`. Naive-UTC columns need the
`new Date().toISOString().replace("Z", "")` form used by `utcNow()` in
`modules/clients/adapters/clients.repository.ts`; writing an ISO string with the `Z` shifts the value.

### telegram-webhook specifics

- Always answers `200 {ok:true}`, including on parse failure or a failed insert —
  a non-200 makes Telegram redeliver the update forever. Errors go to
  `console.error`, not the response.
- Unhandled update kinds (photos, joins, edits) are acknowledged and dropped.
- Rejects requests whose `x-telegram-bot-api-secret-token` header does not match
  `TELEGRAM_WEBHOOK_SECRET`, when that secret is set.
- The reply is generated by OpenAI from the client's last 5 messages
  (`openai.http-client.ts`) and runs in `EdgeRuntime.waitUntil` *after* the response — work that must outlive the
  response goes through `runInBackground`, never a bare `await`.
- A Telegram user is matched to `clients.user_telegram_id`, created on first
  contact; the bot's own reply is stored as a message with `author: "bot"`.
- Code layout: `index.ts` guards and parses; `register-incoming-message` and
  `reply-to-client` use cases in `modules/clients/application`; the
  `clients`/`messages` repositories and `telegram.http-client.ts` (Bot API) and `openai.http-client.ts` (OpenAI) in
  `modules/clients/adapters`. A missing `TELEGRAM_BOT_TOKEN` surfaces when the
  reply is sent (logged in the background task), not as a 500.

## Frontend

`managers-panel/CLAUDE.md` holds the binding rules (Page-First FSD, page-local
Zustand instead of prop drilling, state-placement table, naming). Read it before
touching anything under `managers-panel/src`. The panel is read-only — it has
queries, no mutations.

`VITE_FUNCTIONS_URL` (in `managers-panel/.env`) points at the **deployed**
project's `/functions/v1`; `shared/api/config.ts` throws at import time if it is
missing. Nothing here assumes a local `supabase start` stack.

## Secrets

`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `OPENAI_API_KEY` (optional `OPENAI_MODEL`, default `gpt-4o-mini`) and `MCP_TOKEN` live only in
Edge Function secrets. Never ask for a token in the conversation and never run a
command containing one — use the `set-telegram-webhook` skill, which has the user
run `npm run set-webhook` themselves with hidden input; the user sets
`MCP_TOKEN` and exports the same value as `ARTICLES_MCP_TOKEN` in their own
terminal. Edge Functions
pick up new secrets only on `npm run deploy`.
