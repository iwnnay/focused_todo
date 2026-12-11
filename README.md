# Workboard

A personal dashboard and lightweight development workbench built with SvelteKit, SQLite (Drizzle ORM) and Svelte 5 runes. Server-rendered, themeable, deploys as a Node.js process.

## Features

| Page                             | What it does                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dashboard** (`/`)              | Clock, to-do list, multi-column note editor, reminder scratch-pad                                                                                                                                                                                              |
| **Bookmarks** (`/bookmarks`)     | Collapsible folder tree, inline CRUD (name · URL · description)                                                                                                                                                                                                |
| **IDE** (`/ide`)                 | Git-coloured file explorer with create/rename/delete, tabs, two panes (stacked or side by side), vim editor, quick open, find in files, back/forward history; Ctrl+click go-to-definition / usages and hover types for TypeScript, JavaScript and Svelte files |
| **Diff** (`/diff`)               | Git diff viewer: file list, highlighted hunks, side-by-side mode, live change checks, stage all, commit, edit in place, code search                                                                                                                            |
| **Full Review** (`/full-review`) | Long-running codebase review: tracks which files in chosen directories were created, updated or deleted since they were last reviewed                                                                                                                          |
| **Compare** (`/compare`)         | Paste two texts and see a word-level diff                                                                                                                                                                                                                      |
| **Docs** (`/docs`)               | Browse a project's documentation files with a summary or raw highlighted view                                                                                                                                                                                  |
| **Ollama** (`/ollama`)           | Local Ollama status, models, logs and model pulls                                                                                                                                                                                                              |

Available from every page:

- **Page menu**: click the page name in the upper-left corner to switch pages or open the projects manager.
- **Servers**: the monitor button in the upper-right corner opens the servers modal (start, stop and watch your dev servers).
- **Projects**: the projects manager (from the page menu, or "Manage projects…" in any project picker) adds, renames, moves and deletes projects and holds per-project settings. Project pickers on the Diff and IDE pages mark projects with uncommitted changes with `*`.

## Stack

- **Framework**: SvelteKit 2, Svelte 5 (runes mode project-wide)
- **Database**: SQLite via `better-sqlite3` + Drizzle ORM
- **Adapter**: `@sveltejs/adapter-node` (self-hosted Node.js server)
- **Editor**: CodeMirror 6 with `@replit/codemirror-vim`
- **Code intelligence**: the `typescript` language service, with `svelte2tsx` for `.svelte` files
- **Styling**: scoped component CSS + CSS custom properties from `src/lib/themes.ts`
- **Tests**: Vitest (node server tests + browser component tests via Playwright)

## Development

```sh
yarn install
cp .env.example .env       # set DATABASE_URL=local.db and pick a WORKBOARD_THEME

yarn db:push               # create/sync tables from schema
yarn dev                   # vite dev server on :7010
```

## Database

```sh
yarn db:push       # push schema changes (dev / safe for SQLite)
yarn db:generate   # generate a migration file
yarn db:migrate    # run migration files (use in CI / production)
yarn db:studio     # open Drizzle Studio in the browser
```

## Building & previewing

```sh
yarn build         # outputs to ./build/
PORT=7010 node build/index.js   # run the production build locally
```

`typescript` and `svelte2tsx` are runtime dependencies kept out of the server bundle (`ssr.external` in `vite.config.ts`), so the production folder needs `yarn install` for them.

## Tests

```sh
yarn test          # run all tests once (server + browser)
yarn test:unit     # vitest in watch mode
yarn check         # svelte-check
yarn lint          # prettier + eslint
```

All tests live in the top-level `tests/` folder:

- `tests/lib/**/*.test.ts` run in node (server code, stores, pure helpers).
- `tests/**/*.svelte.test.ts` and `tests/components/**` run in Chromium through Playwright.

## Deploying (Windows)

Run `deploy.ps1` from PowerShell in the project root:

```powershell
.\deploy.ps1
```

The script:

1. Kills any process listening on port 7200
2. `git pull`
3. `yarn install --frozen-lockfile`
4. `yarn db:push` (applies schema changes to the SQLite file)
5. `yarn build`
6. Starts `node build/index.js` on port 7200 in a hidden background window

Server logs land in `logs/server.log` and `logs/server.error.log`.

## Project structure

```
src/
├── hooks.server.ts         # injects the chosen theme's CSS tokens
├── lib/
│   ├── *-api.ts            # typed client calls per feature (api.ts is the fetch helper)
│   ├── themes.ts           # theme token sets (WORKBOARD_THEME)
│   ├── types.ts            # shared TypeScript types
│   ├── components/         # shared UI: AppMenu, ServersButton, ProjectPicker, modals, FileEditor, CodeSearchModal
│   │   └── code-editor/    # the shared CodeMirror editor (vim, clipboard keys, search, language features)
│   ├── ide/                # IDE client: workspace (tabs/panes), explorer, quick open, history, language client
│   └── server/             # server-only code: git, diff, code search, projects, servers, IDE files,
│       │                   #   TypeScript/Svelte language service, full review
│       └── db/             # Drizzle client and schema
└── routes/
    ├── +layout.svelte      # global CSS and the projects modal
    ├── +page.svelte        # Dashboard
    ├── bookmarks/ ide/ diff/ full-review/ compare/ docs/ ollama/
    └── api/                # REST endpoints
tests/
├── components/             # browser component tests
└── lib/                    # node tests (lib/server for server code)
docs/
└── roadmap.md
```

## Theming

Themes live in `src/lib/themes.ts` and are chosen with `WORKBOARD_THEME` in `.env` (`red` (default), `purple`, `pink`, `blue`, `amber` or `light-blue`). `hooks.server.ts` injects the chosen theme's tokens into every page. Components use only the tokens:

```css
--bg, --bg-2              /* page backgrounds */
--surface, --surface-2    /* card / panel surfaces */
--border, --border-2      /* borders */
--accent, --accent-muted, --accent-bg, --accent-soft
--text, --text-2          /* primary + secondary text */
--text-muted, --text-dim, --text-ghost, --text-faint
--diff-*, --git-*         /* diff and git-status colours */
```
