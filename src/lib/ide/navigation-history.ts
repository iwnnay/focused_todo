import { isWithinPath } from './explorer-tree';

export type NavigationLocation = { path: string; line: number; column: number };

const defaultCapacity = 100;
const nearbyLineDistance = 10;

const sameLocation = (first: NavigationLocation, second: NavigationLocation): boolean =>
	first.path === second.path && first.line === second.line && first.column === second.column;

const isNearby = (first: NavigationLocation, second: NavigationLocation): boolean =>
	first.path === second.path && Math.abs(first.line - second.line) <= nearbyLineDistance;

export class NavigationHistory {
	private entries: NavigationLocation[] = [];
	private position = -1;

	constructor(private readonly capacity = defaultCapacity) {}

	get canGoBack(): boolean {
		return this.position > 0;
	}

	get canGoForward(): boolean {
		return this.position < this.entries.length - 1;
	}

	get current(): NavigationLocation | null {
		return this.entries[this.position] ?? null;
	}

	record(location: NavigationLocation, options: { force: boolean } = { force: false }): void {
		const current = this.current;
		if (current && sameLocation(current, location)) {
			return;
		}
		if (current && !options.force && isNearby(current, location)) {
			this.entries[this.position] = location;
			return;
		}
		this.entries = [...this.entries.slice(0, this.position + 1), location];
		if (this.entries.length > this.capacity) {
			this.entries = this.entries.slice(this.entries.length - this.capacity);
		}
		this.position = this.entries.length - 1;
	}

	back(live: NavigationLocation | null): NavigationLocation | null {
		if (live) {
			this.record(live);
		}
		if (!this.canGoBack) {
			return null;
		}
		this.position -= 1;
		return this.current;
	}

	forward(): NavigationLocation | null {
		if (!this.canGoForward) {
			return null;
		}
		this.position += 1;
		return this.current;
	}

	renamePath(oldPath: string, newPath: string): void {
		this.entries = this.entries.map((entry) =>
			isWithinPath(oldPath, entry.path)
				? { ...entry, path: newPath + entry.path.slice(oldPath.length) }
				: entry
		);
	}

	removePath(removedPath: string): void {
		const kept = this.entries.filter((entry) => !isWithinPath(removedPath, entry.path));
		const removedBefore = this.entries
			.slice(0, this.position + 1)
			.filter((entry) => isWithinPath(removedPath, entry.path)).length;
		this.entries = kept;
		this.position = Math.min(kept.length - 1, Math.max(-1, this.position - removedBefore));
		if (this.position === -1 && kept.length > 0) {
			this.position = 0;
		}
	}
}
