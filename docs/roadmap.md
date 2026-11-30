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

- [ ] Lightweight in-browser IDE (file tree, editor, search) built on projects
  - [x] One shared editor (vim, system clipboard keys, in-file search) used by the diff edit mode and the code search preview
  - [x] IDE page: git-coloured file explorer with create/rename/delete, tabs, saving
  - [x] Top/bottom split (vim :sp, Ctrl+Space j/k), quick open, find in files, back/forward history, reloading files changed on disk
  - [x] TypeScript go-to-definition, usages and hover (Ctrl+click, usages list, hover with const values)
  - [ ] Python go-to-definition, usages and hover (a Python language server such as Pyright behind the same /api/ide/language endpoint)
  - [x] Svelte go-to-definition, usages and hover (svelte2tsx, script and template)
  - [x] Side-by-side panes (:vsp), moving panes to an edge (Ctrl+Space Shift+H/J/K/L) and tabs between groups; tab menu with close others / close all others
- [x] Edit files straight from the code search window (Find in files in the IDE opens results in tabs)
- [x] Servers reachable from every page: a monitor button beside the nav drawer opens them in a modal (replaces the old Servers page)
