import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { createProjectChanges } from '$lib/project-changes.svelte';

describe('project changes inside an effect', () => {
	it('can be noted from an effect without the effect re-running itself', () => {
		const changes = createProjectChanges(async () => ({
			changedProjectIds: [],
			appRootChanged: false,
			failures: []
		}));
		let runs = 0;

		const dispose = $effect.root(() => {
			$effect(() => {
				runs += 1;
				changes.note('alpha', true);
			});
		});
		flushSync();
		dispose();

		expect(runs).toBe(1);
		expect(changes.has('alpha')).toBe(true);
	});
});
