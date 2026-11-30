import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { ideApi } from '$lib/ide-api';
import type { EntryChange, EntryKind, EntryRename } from '$lib/server/ide-files';
import type { IdeDirectoryListing, IdeTree } from '$lib/server/ide-tree';
import {
	ancestorsOf,
	buildChildren,
	changedDirectories,
	isWithinPath,
	pathSetOf,
	visibleRows,
	type ExplorerChild,
	type ExplorerRow
} from './explorer-tree';

const messageOf = (caught: unknown): string =>
	caught instanceof Error ? caught.message : String(caught);

const emptyTree: Pick<
	IdeTree,
	'files' | 'directories' | 'ignoredFiles' | 'ignoredDirectories' | 'missing'
> = { files: [], directories: [], ignoredFiles: [], ignoredDirectories: [], missing: [] };

export class ExplorerStore {
	tree = $state.raw<IdeTree | null>(null);
	loadedListings = new SvelteMap<string, IdeDirectoryListing>();
	expanded = new SvelteSet<string>();
	selected = $state<string | null>(null);
	loading = $state(false);
	error = $state('');

	children = $derived(buildChildren(this.tree ?? emptyTree, this.loadedListings.values()));
	rows = $derived<ExplorerRow[]>(visibleRows(this.children, this.expanded));
	changed = $derived(changedDirectories(this.tree?.statuses ?? {}, this.tree?.missing ?? []));
	quickOpenFiles = $derived([
		...(this.tree?.files ?? []),
		...(this.tree?.ignoredFiles ?? []),
		...[...this.loadedListings.values()].flatMap((listing) => listing.files)
	]);
	fileSet = $derived(pathSetOf(this.quickOpenFiles));
	ignoredFileSet = $derived(
		pathSetOf([
			...(this.tree?.ignoredFiles ?? []),
			...[...this.loadedListings.values()].flatMap((listing) => listing.files)
		])
	);

	constructor(readonly projectId: string) {}

	childAt(path: string): ExplorerChild | null {
		return this.rows.find((row) => row.path === path) ?? null;
	}

	isOpenableFile(path: string): boolean {
		const row = this.childAt(path);
		return row ? row.kind === 'file' && !row.missing : this.fileSet.has(path);
	}

	async refresh(): Promise<void> {
		this.loading = true;
		try {
			const tree = await ideApi.tree(this.projectId);
			const reloads = [...this.loadedListings.keys()].filter((path) => this.expanded.has(path));
			this.tree = tree;
			this.error = '';
			this.loadedListings.clear();
			await Promise.all(reloads.map((path) => this.loadListing(path)));
		} catch (caught) {
			this.error = `loading the file tree: ${messageOf(caught)}`;
		} finally {
			this.loading = false;
		}
	}

	private async loadListing(path: string): Promise<void> {
		try {
			this.loadedListings.set(path, await ideApi.children(this.projectId, path));
		} catch (caught) {
			this.error = messageOf(caught);
		}
	}

	async toggle(path: string): Promise<void> {
		const row = this.childAt(path);
		if (!row || row.kind !== 'directory') {
			return;
		}
		if (this.expanded.has(path)) {
			this.expanded.delete(path);
			return;
		}
		this.expanded.add(path);
		if (row.ignored && !this.loadedListings.has(path)) {
			await this.loadListing(path);
		}
	}

	reveal(path: string): void {
		for (const ancestor of ancestorsOf(path)) {
			this.expanded.add(ancestor);
		}
		this.selected = path;
	}

	collapseAll(): void {
		this.expanded.clear();
	}

	async create(kind: EntryKind, path: string): Promise<EntryChange> {
		const created = await ideApi.create(this.projectId, path, kind);
		await this.refresh();
		this.reveal(created.path);
		if (kind === 'directory') {
			this.expanded.add(created.path);
		}
		return created;
	}

	async rename(path: string, newPath: string): Promise<EntryRename> {
		const renamed = await ideApi.rename(this.projectId, path, newPath);
		const wasExpanded = [...this.expanded].filter((entry) => isWithinPath(path, entry));
		for (const entry of wasExpanded) {
			this.expanded.delete(entry);
			this.expanded.add(newPath + entry.slice(path.length));
		}
		await this.refresh();
		this.reveal(renamed.newPath);
		return renamed;
	}

	async remove(path: string): Promise<EntryChange> {
		const removed = await ideApi.remove(this.projectId, path);
		for (const entry of [...this.expanded]) {
			if (isWithinPath(path, entry)) {
				this.expanded.delete(entry);
			}
		}
		if (this.selected && isWithinPath(path, this.selected)) {
			this.selected = null;
		}
		await this.refresh();
		return removed;
	}
}
