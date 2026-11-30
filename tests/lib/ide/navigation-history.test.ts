import { describe, expect, it } from 'vitest';
import { NavigationHistory } from '$lib/ide/navigation-history';

const at = (path: string, line: number, column = 1) => ({ path, line, column });

describe('NavigationHistory', () => {
	it('walks back and forward through forced jumps', () => {
		const history = new NavigationHistory();
		history.record(at('a.ts', 1), { force: true });
		history.record(at('b.ts', 40), { force: true });
		history.record(at('c.ts', 5), { force: true });

		expect(history.back(null)).toEqual(at('b.ts', 40));
		expect(history.back(null)).toEqual(at('a.ts', 1));
		expect(history.back(null)).toBeNull();
		expect(history.forward()).toEqual(at('b.ts', 40));
		expect(history.forward()).toEqual(at('c.ts', 5));
		expect(history.forward()).toBeNull();
	});

	it('merges small cursor moves within the same file into one entry', () => {
		const history = new NavigationHistory();
		history.record(at('a.ts', 10), { force: true });
		history.record(at('a.ts', 14));
		history.record(at('a.ts', 18));

		expect(history.canGoBack).toBe(false);
		expect(history.current).toEqual(at('a.ts', 18));
	});

	it('keeps a separate entry for a big move within a file', () => {
		const history = new NavigationHistory();
		history.record(at('a.ts', 10), { force: true });
		history.record(at('a.ts', 200));

		expect(history.back(null)).toEqual(at('a.ts', 10));
	});

	it('remembers the live position when going back so forward returns to it', () => {
		const history = new NavigationHistory();
		history.record(at('a.ts', 1), { force: true });
		history.record(at('b.ts', 1), { force: true });

		expect(history.back(at('b.ts', 300))).toEqual(at('b.ts', 1));
		expect(history.forward()).toEqual(at('b.ts', 300));
	});

	it('drops the forward entries when a new jump is made after going back', () => {
		const history = new NavigationHistory();
		history.record(at('a.ts', 1), { force: true });
		history.record(at('b.ts', 1), { force: true });
		history.back(null);
		history.record(at('c.ts', 1), { force: true });

		expect(history.canGoForward).toBe(false);
		expect(history.back(null)).toEqual(at('a.ts', 1));
	});

	it('forgets the oldest entries beyond its capacity', () => {
		const history = new NavigationHistory(3);
		for (const name of ['a', 'b', 'c', 'd']) {
			history.record(at(`${name}.ts`, 1), { force: true });
		}

		history.back(null);
		history.back(null);

		expect(history.current).toEqual(at('b.ts', 1));
		expect(history.canGoBack).toBe(false);
	});

	it('follows renames and drops deleted files', () => {
		const history = new NavigationHistory();
		history.record(at('src/old/a.ts', 1), { force: true });
		history.record(at('src/keep.ts', 1), { force: true });
		history.record(at('src/old/b.ts', 1), { force: true });

		history.renamePath('src/old', 'src/new');
		expect(history.current).toEqual(at('src/new/b.ts', 1));

		history.removePath('src/new');
		expect(history.current).toEqual(at('src/keep.ts', 1));
		expect(history.canGoBack).toBe(false);
	});
});
