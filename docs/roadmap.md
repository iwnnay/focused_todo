# Diff section

- [x] Add line numbers to the diff
- [x] Add ability to pull in lines
- [x] When I highlight a word, do a highlight on all the same words.
- [x] Add the ability to do a side-by-side, toggleable
- [x] ability to copy a filename and line referance based on the highlighted text
- [x] Search the codebase for highlighted text from the diff view

# Projects

- [x] Central projects manager (add, rename, move, delete) reachable from every page
- [x] Per-project settings: test globs, search excludes, important directories
- [x] Folder explorer instead of typed paths
- [x] Code search follows .gitignore, with tests filtered by the project's test globs

# Next up

- [ ] Lightweight in-browser IDE (file tree, editor, search) built on projects; everything done except Python
  - [x] One shared editor (vim, system clipboard keys, in-file search) used by the diff edit mode and the code search preview
  - [x] IDE page: git-coloured file explorer with create/rename/delete, tabs, saving
  - [x] Top/bottom split (vim :sp, Ctrl+Space j/k), quick open, find in files, back/forward history, reloading files changed on disk
  - [x] TypeScript go-to-definition, usages and hover (Ctrl+click, usages list, hover with const values)
  - [ ] Python go-to-definition, usages and hover (a Python language server such as Pyright behind the same /api/ide/language endpoint)
  - [x] Svelte go-to-definition, usages and hover (svelte2tsx, script and template)
  - [x] Side-by-side panes (:vsp), moving panes to an edge (Ctrl+Space Shift+H/J/K/L) and tabs between groups; tab menu with close others / close all others
- [x] Edit files straight from the code search window (Find in files in the IDE opens results in tabs)
- [x] Servers reachable from every page: a monitor button in the upper-right corner of every page header opens them in a modal (replaces the old Servers page)
- [x] Page menu: click the page name in the upper-left corner to switch pages (replaces the floating nav drawer)
- [x] Project pickers on Diff and IDE mark projects with uncommitted changes (`*`, checked when the menu opens)

# Ideas (not scheduled)

- Diff viewing on `@codemirror/merge`, so the diff table becomes the shared editor
- Run the language service in a worker thread; add diagnostics and autocomplete
- Send unsaved text from every open tab to the language service, not just the current one
- Wire vim's `"+` register to the system clipboard
- Stage and unstage from the IDE explorer
- Read-only view for files over 2 MiB
- A file watcher instead of refreshing on window focus
