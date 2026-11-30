import { SvelteMap } from 'svelte/reactivity';
import type { ChangeSet } from '@codemirror/state';
import { fileApi } from '$lib/file-api';
import { ideApi } from '$lib/ide-api';
import { formatClockTime } from '$lib/servers-view';
import type { Eol } from '$lib/server/text-files';
import type {
	CodeEditorController,
	EditorLocation,
	KeyedEditorReveal
} from '$lib/components/code-editor/code-editor-binding';
import { isWithinPath } from './explorer-tree';
import { NavigationHistory, type NavigationLocation } from './navigation-history';

export type DiskState = 'same' | 'changed' | 'deleted';

export type OpenFile = {
	path: string;
	content: string | null;
	buffer: string | null;
	baseHash: string;
	eol: Eol;
	dirty: boolean;
	loadError: string | null;
	diskState: DiskState;
	diskHash: string | null;
	conflict: string | null;
	saving: boolean;
	status: string;
};

export type PaneModel = {
	id: string;
	tabs: string[];
	active: string | null;
	reveal: KeyedEditorReveal | null;
};

export type RevealTarget = { line: number; column?: number };

export type PaneDirection = 'down' | 'up' | 'left' | 'right' | 'next' | 'previous';

export const paneDirections: readonly PaneDirection[] = [
	'down',
	'up',
	'left',
	'right',
	'next',
	'previous'
];

export const isPaneDirection = (command: string): command is PaneDirection =>
	(paneDirections as readonly string[]).includes(command);

export type PaneLayout = 'rows' | 'columns';

export type PaneEdge = 'top' | 'bottom' | 'left' | 'right';

export type TabCloseScope = 'othersInGroup' | 'allOthers' | 'toTheRight';

export type TabReference = { paneId: string; path: string };

type OpenOptions = { paneId?: string; reveal?: RevealTarget; recordHistory?: boolean };

type PersistedPane = { tabs: string[]; active: string | null };

type PersistedState = { panes: PersistedPane[]; focusedPane: number; layout?: PaneLayout };

export const primaryPaneId = 'primary';
export const secondaryPaneId = 'secondary';

const maximumPanes = 2;
const cursorHistoryDelayMilliseconds = 1000;

const messageOf = (caught: unknown): string =>
	caught instanceof Error ? caught.message : String(caught);

const unloadedFile = (path: string): OpenFile => ({
	path,
	content: null,
	buffer: null,
	baseHash: '',
	eol: 'lf',
	dirty: false,
	loadError: null,
	diskState: 'same',
	diskHash: null,
	conflict: null,
	saving: false,
	status: ''
});

const emptyPane = (id: string): PaneModel => ({ id, tabs: [], active: null, reveal: null });

const renamedPath = (path: string, oldPath: string, newPath: string): string =>
	isWithinPath(oldPath, path) ? newPath + path.slice(oldPath.length) : path;

export class IdeWorkspace {
	files = new SvelteMap<string, OpenFile>();
	panes = $state<PaneModel[]>([emptyPane(primaryPaneId)]);
	focusedPaneId = $state(primaryPaneId);
	layout = $state<PaneLayout>('rows');
	historyState = $state({ canGoBack: false, canGoForward: false });
	anyDirty = $derived([...this.files.values()].some((file) => file.dirty));
	onFileSaved: ((path: string) => void) | null = null;

	private controllers = new SvelteMap<string, CodeEditorController>();
	private pendingFocusPaneId: string | null = null;
	private history = new NavigationHistory();
	private revealNonce = 0;
	private cursorTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly projectId: string) {}

	private get storageKey(): string {
		return `ide_state_${this.projectId || 'default'}`;
	}

	paneById(paneId: string): PaneModel | null {
		return this.panes.find((pane) => pane.id === paneId) ?? null;
	}

	get focusedPane(): PaneModel {
		return this.paneById(this.focusedPaneId) ?? this.panes[0];
	}

	get isSplit(): boolean {
		return this.panes.length > 1;
	}

	registerController(paneId: string, controller: CodeEditorController): void {
		this.controllers.set(paneId, controller);
		if (this.pendingFocusPaneId === paneId) {
			this.pendingFocusPaneId = null;
			controller.focus();
		}
	}

	unregisterController(paneId: string): void {
		this.controllers.delete(paneId);
	}

	focusEditor(paneId: string): void {
		const controller = this.controllers.get(paneId);
		this.pendingFocusPaneId = controller ? null : paneId;
		controller?.focus();
	}

	private controllersHolding(path: string): CodeEditorController[] {
		return this.panes
			.filter((pane) => pane.tabs.includes(path))
			.map((pane) => this.controllers.get(pane.id))
			.filter((controller): controller is CodeEditorController => !!controller);
	}

	textOf(path: string): string | null {
		for (const controller of this.controllersHolding(path)) {
			const text = controller.textOf(path);
			if (text !== null) {
				return text;
			}
		}
		return this.files.get(path)?.buffer ?? null;
	}

	selectedText(): string {
		const pane = this.focusedPane;
		return pane.active ? (this.controllers.get(pane.id)?.selectedText(pane.active) ?? '') : '';
	}

	private updateFile(path: string, change: Partial<OpenFile>): void {
		const file = this.files.get(path);
		if (file) {
			this.files.set(path, { ...file, ...change });
		}
	}

	private async loadFile(path: string): Promise<void> {
		if (this.files.has(path)) {
			return;
		}
		this.files.set(path, unloadedFile(path));
		try {
			const loaded = await fileApi.read(this.projectId, path);
			this.updateFile(path, {
				content: loaded.content,
				baseHash: loaded.baseHash,
				eol: loaded.eol
			});
		} catch (caught) {
			this.updateFile(path, { loadError: messageOf(caught) });
		}
	}

	private locationIn(pane: PaneModel): NavigationLocation | null {
		const cursor = pane.active ? this.controllers.get(pane.id)?.cursorOf(pane.active) : null;
		return pane.active
			? { path: pane.active, line: cursor?.line ?? 1, column: cursor?.column ?? 1 }
			: null;
	}

	private syncHistoryState(): void {
		this.historyState = {
			canGoBack: this.history.canGoBack,
			canGoForward: this.history.canGoForward
		};
	}

	private recordLocation(location: NavigationLocation | null, force: boolean): void {
		if (location) {
			this.history.record(location, { force });
			this.syncHistoryState();
		}
	}

	async openFile(path: string, options: OpenOptions = {}): Promise<void> {
		const pane = this.paneById(options.paneId ?? this.focusedPaneId) ?? this.panes[0];
		const recordHistory = options.recordHistory ?? true;
		if (recordHistory) {
			this.recordLocation(this.locationIn(this.focusedPane), true);
		}
		if (!pane.tabs.includes(path)) {
			pane.tabs.push(path);
		}
		pane.active = path;
		this.focusedPaneId = pane.id;
		this.persist();
		await this.loadFile(path);
		if (options.reveal) {
			this.revealNonce += 1;
			pane.reveal = { key: path, ...options.reveal, nonce: this.revealNonce };
		}
		if (recordHistory) {
			this.recordLocation(
				options.reveal
					? { path, line: options.reveal.line, column: options.reveal.column ?? 1 }
					: this.locationIn(pane),
				true
			);
		}
	}

	activate(paneId: string, path: string): void {
		const pane = this.paneById(paneId);
		if (!pane || !pane.tabs.includes(path) || pane.active === path) {
			if (pane) {
				this.focusedPaneId = paneId;
			}
			return;
		}
		this.recordLocation(this.locationIn(pane), true);
		pane.active = path;
		this.focusedPaneId = paneId;
		this.recordLocation(this.locationIn(pane), true);
		this.persist();
	}

	noteCursor(paneId: string, path: string, location: EditorLocation): void {
		if (this.cursorTimer !== null) {
			clearTimeout(this.cursorTimer);
		}
		this.cursorTimer = setTimeout(() => {
			this.cursorTimer = null;
			if (this.focusedPaneId === paneId) {
				this.recordLocation({ path, line: location.line, column: location.column }, false);
			}
		}, cursorHistoryDelayMilliseconds);
	}

	async navigate(direction: 'back' | 'forward'): Promise<void> {
		const target =
			direction === 'back'
				? this.history.back(this.locationIn(this.focusedPane))
				: this.history.forward();
		this.syncHistoryState();
		if (!target) {
			return;
		}
		await this.openFile(target.path, {
			reveal: { line: target.line, column: target.column },
			recordHistory: false
		});
	}

	isOpenElsewhere(paneId: string, path: string): boolean {
		return this.panes.some((pane) => pane.id !== paneId && pane.tabs.includes(path));
	}

	closeTab(paneId: string, path: string): void {
		const pane = this.paneById(paneId);
		const position = pane ? pane.tabs.indexOf(path) : -1;
		if (!pane || position === -1) {
			return;
		}
		pane.tabs.splice(position, 1);
		if (pane.active === path) {
			pane.active = pane.tabs[Math.min(position, pane.tabs.length - 1)] ?? null;
		}
		this.controllers.get(paneId)?.forget(path);
		if (!this.panes.some((candidate) => candidate.tabs.includes(path))) {
			this.files.delete(path);
		}
		if (pane.tabs.length === 0 && this.isSplit) {
			this.closePane(paneId);
			return;
		}
		this.persist();
	}

	tabsClosedBy(paneId: string, path: string, scope: TabCloseScope): TabReference[] {
		const pane = this.paneById(paneId);
		const position = pane ? pane.tabs.indexOf(path) : -1;
		if (!pane || position === -1) {
			return [];
		}
		if (scope === 'toTheRight') {
			return pane.tabs.slice(position + 1).map((tab) => ({ paneId, path: tab }));
		}
		return this.panes
			.filter((candidate) => scope === 'allOthers' || candidate.id === paneId)
			.flatMap((candidate) =>
				candidate.tabs
					.filter((tab) => !(candidate.id === paneId && tab === path))
					.map((tab) => ({ paneId: candidate.id, path: tab }))
			);
	}

	unsavedLostBy(closing: readonly TabReference[]): string[] {
		const isClosing = (paneId: string, path: string) =>
			closing.some((tab) => tab.paneId === paneId && tab.path === path);
		const stillOpen = (path: string) =>
			this.panes.some((pane) => pane.tabs.includes(path) && !isClosing(pane.id, path));
		return closing
			.map((tab) => tab.path)
			.filter((path, pathIndex, paths) => paths.indexOf(path) === pathIndex)
			.filter((path) => this.files.get(path)?.dirty && !stillOpen(path));
	}

	closeTabs(keepPaneId: string, keepPath: string, closing: readonly TabReference[]): void {
		for (const tab of closing) {
			this.closeTab(tab.paneId, tab.path);
		}
		this.activate(this.paneById(keepPaneId) ? keepPaneId : this.focusedPaneId, keepPath);
		this.persist();
	}

	cycleTab(paneId: string, direction: 'next' | 'previous'): void {
		const pane = this.paneById(paneId);
		const position = pane && pane.active ? pane.tabs.indexOf(pane.active) : -1;
		const offset = direction === 'next' ? 1 : -1;
		if (!pane || pane.tabs.length < 2 || position === -1) {
			return;
		}
		this.activate(paneId, pane.tabs[(position + offset + pane.tabs.length) % pane.tabs.length]);
	}

	private freePaneId(): string {
		return this.panes.some((pane) => pane.id === primaryPaneId) ? secondaryPaneId : primaryPaneId;
	}

	async split(path: string | null, layout: PaneLayout = 'rows'): Promise<void> {
		const source = this.focusedPane;
		const target = path ?? source.active;
		this.layout = layout;
		if (!this.isSplit) {
			this.panes.push(emptyPane(this.freePaneId()));
		}
		const other = this.panes.find((pane) => pane.id !== source.id) ?? this.panes[0];
		this.focusedPaneId = other.id;
		this.persist();
		if (target) {
			await this.openFile(target, { paneId: other.id });
		}
	}

	closePane(paneId: string): void {
		const closing = this.paneById(paneId);
		const remaining = this.panes.find((pane) => pane.id !== paneId);
		const closingController = this.controllers.get(paneId);
		if (!closing || !remaining) {
			return;
		}
		for (const path of closing.tabs) {
			const unsaved = this.files.get(path)?.dirty ? closingController?.textOf(path) : null;
			if (unsaved !== null && unsaved !== undefined && !remaining.tabs.includes(path)) {
				this.updateFile(path, { buffer: unsaved });
			}
			if (!remaining.tabs.includes(path)) {
				remaining.tabs.push(path);
			}
		}
		remaining.active = remaining.active ?? closing.active;
		this.panes = this.panes.filter((pane) => pane.id !== paneId);
		this.controllers.delete(paneId);
		this.focusedPaneId = remaining.id;
		this.persist();
	}

	keepOnly(paneId: string): void {
		for (const pane of this.panes.filter((candidate) => candidate.id !== paneId)) {
			this.closePane(pane.id);
		}
	}

	focusPane(direction: PaneDirection): string | null {
		const position = this.panes.findIndex((pane) => pane.id === this.focusedPaneId);
		const step = ['down', 'right', 'next'].includes(direction) ? 1 : -1;
		const wraps = direction === 'next' || direction === 'previous';
		const alongLayout =
			this.layout === 'rows'
				? direction === 'up' || direction === 'down'
				: direction === 'left' || direction === 'right';
		const nextPosition = wraps
			? (position + step + this.panes.length) % this.panes.length
			: position + step;
		const target = this.panes[nextPosition];
		if (!target || target.id === this.focusedPaneId || (!wraps && !alongLayout)) {
			return null;
		}
		this.focusedPaneId = target.id;
		return target.id;
	}

	movePane(paneId: string, edge: PaneEdge): boolean {
		const moving = this.paneById(paneId);
		const others = this.panes.filter((pane) => pane.id !== paneId);
		if (!moving || others.length === 0) {
			return false;
		}
		this.layout = edge === 'top' || edge === 'bottom' ? 'rows' : 'columns';
		this.panes = edge === 'top' || edge === 'left' ? [moving, ...others] : [...others, moving];
		this.focusedPaneId = paneId;
		this.persist();
		return true;
	}

	canMoveTab(paneId: string): boolean {
		return this.isSplit || (this.paneById(paneId)?.tabs.length ?? 0) > 1;
	}

	moveTab(paneId: string, path: string): string | null {
		const source = this.paneById(paneId);
		const unsaved = this.files.get(path)?.dirty
			? (this.controllers.get(paneId)?.textOf(path) ?? null)
			: null;
		if (!source || !source.tabs.includes(path) || !this.canMoveTab(paneId)) {
			return null;
		}
		if (!this.isSplit) {
			this.panes.push(emptyPane(this.freePaneId()));
		}
		const target = this.panes.find((pane) => pane.id !== paneId) ?? null;
		if (!target) {
			return null;
		}
		if (unsaved !== null && !target.tabs.includes(path)) {
			this.updateFile(path, { buffer: unsaved });
		}
		if (!target.tabs.includes(path)) {
			target.tabs.push(path);
		}
		target.active = path;
		this.closeTab(paneId, path);
		this.focusedPaneId = target.id;
		this.persist();
		return target.id;
	}

	mirrorChanges(sourcePaneId: string, path: string, changes: ChangeSet): void {
		for (const pane of this.panes) {
			if (pane.id !== sourcePaneId && pane.tabs.includes(path)) {
				this.controllers.get(pane.id)?.applyExternalChanges(path, changes);
			}
		}
	}

	setDirty(path: string, dirty: boolean): void {
		if (this.files.get(path)?.dirty !== dirty) {
			this.updateFile(path, { dirty });
		}
	}

	setStatus(path: string, status: string): void {
		this.updateFile(path, { status });
	}

	dismissConflict(path: string): void {
		this.updateFile(path, { conflict: null });
	}

	async saveFile(path: string, options: { force?: boolean } = {}): Promise<boolean> {
		const file = this.files.get(path);
		const content = this.textOf(path);
		if (!file || content === null || file.saving || file.content === null) {
			return false;
		}
		this.updateFile(path, { saving: true, status: '' });
		try {
			const outcome = await fileApi.saveProjectFile({
				projectId: this.projectId,
				path,
				content,
				eol: file.eol,
				baseHash: file.baseHash,
				force: options.force ?? false
			});
			if (outcome.kind === 'conflict') {
				this.updateFile(path, { conflict: outcome.message, saving: false });
				return false;
			}
			for (const controller of this.controllersHolding(path)) {
				controller.markSaved(path);
			}
			this.updateFile(path, {
				content,
				buffer: null,
				baseHash: outcome.baseHash,
				conflict: null,
				dirty: false,
				diskState: 'same',
				diskHash: null,
				saving: false,
				status: `saved ${formatClockTime(Date.now())}`
			});
			this.onFileSaved?.(path);
			return true;
		} catch (caught) {
			this.updateFile(path, { saving: false, status: messageOf(caught) });
			return false;
		}
	}

	async reloadFromDisk(path: string): Promise<void> {
		try {
			const loaded = await fileApi.read(this.projectId, path);
			for (const controller of this.controllersHolding(path)) {
				controller.replaceDocument(path, loaded.content, { markSaved: true });
			}
			this.updateFile(path, {
				content: loaded.content,
				buffer: null,
				baseHash: loaded.baseHash,
				eol: loaded.eol,
				dirty: false,
				diskState: 'same',
				diskHash: null,
				conflict: null,
				status: `reloaded from disk ${formatClockTime(Date.now())}`
			});
		} catch (caught) {
			this.updateFile(path, { status: `reloading ${path} from disk: ${messageOf(caught)}` });
		}
	}

	keepMine(path: string): void {
		const file = this.files.get(path);
		if (file?.diskHash) {
			this.updateFile(path, { baseHash: file.diskHash, diskHash: null, diskState: 'same' });
		}
	}

	async checkDiskChanges(): Promise<void> {
		const loaded = [...this.files.values()].filter(
			(file) => file.content !== null && !file.loadError
		);
		let hashes: Record<string, string | null>;
		if (loaded.length === 0) {
			return;
		}
		try {
			hashes = (
				await ideApi.fileHashes(
					this.projectId,
					loaded.map((file) => file.path)
				)
			).hashes;
		} catch {
			return;
		}
		for (const file of loaded) {
			const current = this.files.get(file.path);
			const diskHash = hashes[file.path];
			if (!current || diskHash === undefined) {
				continue;
			}
			if (diskHash === null) {
				this.updateFile(file.path, { diskState: 'deleted' });
			} else if (diskHash === current.baseHash) {
				this.updateFile(file.path, { diskState: 'same', diskHash: null });
			} else if (current.dirty) {
				this.updateFile(file.path, { diskState: 'changed', diskHash });
			} else {
				await this.reloadFromDisk(file.path);
			}
		}
	}

	pathRenamed(oldPath: string, newPath: string): void {
		const affected = [...this.files.keys()].filter((path) => isWithinPath(oldPath, path));
		for (const path of affected) {
			const target = renamedPath(path, oldPath, newPath);
			const file = this.files.get(path);
			this.files.delete(path);
			if (file) {
				this.files.set(target, { ...file, path: target });
			}
			for (const controller of this.controllers.values()) {
				controller.renameKey(path, target, target);
			}
		}
		for (const pane of this.panes) {
			pane.tabs = pane.tabs.map((path) => renamedPath(path, oldPath, newPath));
			pane.active = pane.active === null ? null : renamedPath(pane.active, oldPath, newPath);
			if (pane.reveal) {
				pane.reveal = { ...pane.reveal, key: renamedPath(pane.reveal.key, oldPath, newPath) };
			}
		}
		this.history.renamePath(oldPath, newPath);
		this.persist();
	}

	pathDeleted(deletedPath: string): void {
		const affected = [...this.files.values()].filter((file) =>
			isWithinPath(deletedPath, file.path)
		);
		for (const file of affected) {
			if (file.dirty) {
				this.updateFile(file.path, { diskState: 'deleted' });
				continue;
			}
			for (const pane of this.panes.filter((candidate) => candidate.tabs.includes(file.path))) {
				this.closeTab(pane.id, file.path);
			}
		}
		this.history.removePath(deletedPath);
		this.syncHistoryState();
	}

	persist(): void {
		const state: PersistedState = {
			panes: this.panes.map((pane) => ({ tabs: [...pane.tabs], active: pane.active })),
			layout: this.layout,
			focusedPane: Math.max(
				0,
				this.panes.findIndex((pane) => pane.id === this.focusedPaneId)
			)
		};
		try {
			localStorage.setItem(this.storageKey, JSON.stringify(state));
		} catch {
			return;
		}
	}

	private readPersisted(): PersistedState | null {
		try {
			const raw = localStorage.getItem(this.storageKey);
			return raw ? (JSON.parse(raw) as PersistedState) : null;
		} catch {
			return null;
		}
	}

	async restore(isOpenable: (path: string) => boolean): Promise<void> {
		const saved = this.readPersisted();
		const restoredPanes = (Array.isArray(saved?.panes) ? saved.panes : [])
			.slice(0, maximumPanes)
			.map((persisted, paneIndex) => {
				const tabs = (Array.isArray(persisted?.tabs) ? persisted.tabs : []).filter(
					(path) => typeof path === 'string' && isOpenable(path)
				);
				const active =
					persisted?.active && tabs.includes(persisted.active)
						? persisted.active
						: (tabs[0] ?? null);
				return {
					...emptyPane(paneIndex === 0 ? primaryPaneId : secondaryPaneId),
					tabs,
					active
				};
			})
			.filter((pane, paneIndex) => paneIndex === 0 || pane.tabs.length > 0);
		if (restoredPanes.length === 0 || restoredPanes.every((pane) => pane.tabs.length === 0)) {
			return;
		}
		this.panes = restoredPanes;
		this.layout = saved?.layout === 'columns' ? 'columns' : 'rows';
		this.focusedPaneId =
			restoredPanes[Math.min(saved?.focusedPane ?? 0, restoredPanes.length - 1)].id;
		await Promise.all(
			restoredPanes
				.flatMap((pane) => pane.tabs)
				.filter((path, position, all) => all.indexOf(path) === position)
				.map((path) => this.loadFile(path))
		);
	}
}
