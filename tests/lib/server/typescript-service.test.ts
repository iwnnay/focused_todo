import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answerLanguageRequest, type LanguageAnswer } from '$lib/server/language-service';
import { TypeScriptServiceRegistry } from '$lib/server/typescript-service';

vi.setConfig({ testTimeout: 30_000 });

const answerSource = [
	'/** The answer to everything. */',
	'export const answer = 42;',
	'export function double(value: number): number {',
	'\treturn value * 2;',
	'}',
	''
].join('\n');

const userSource = [
	"import { answer, double } from './answer';",
	'',
	'export const doubled = double(answer);',
	''
].join('\n');

const counterSource = [
	'<script lang="ts">',
	"\timport { answer, double } from './answer';",
	'\tlet { start = 1 }: { start?: number } = $props();',
	"\tconst label = 'Count';",
	'\tconst total = double(start) + answer;',
	'</script>',
	'',
	'<p>{label}: {total}</p>',
	''
].join('\n');

const appSource = [
	'<script lang="ts">',
	"\timport Counter from './Counter.svelte';",
	'</script>',
	'',
	'<Counter start={2} />',
	''
].join('\n');

const componentUserSource = [
	"import Counter from './Counter.svelte';",
	'',
	'export const component = Counter;',
	''
].join('\n');

const svelteFiles = {
	'src/answer.ts': answerSource,
	'src/Counter.svelte': counterSource,
	'src/App.svelte': appSource,
	'src/use-counter.ts': componentUserSource
};

const temporaryRoots: string[] = [];
let registry: TypeScriptServiceRegistry;

const makeProject = (files: Record<string, string>): string => {
	const root = mkdtempSync(join(tmpdir(), 'typescript-service-'));
	temporaryRoots.push(root);
	writeFileSync(
		join(root, 'tsconfig.json'),
		JSON.stringify({
			compilerOptions: {
				strict: true,
				target: 'ES2022',
				module: 'ESNext',
				moduleResolution: 'bundler'
			},
			include: ['src']
		})
	);
	mkdirSync(join(root, 'src'));
	for (const [path, content] of Object.entries(files)) {
		writeFileSync(join(root, path), content);
	}
	return root;
};

const ask = (
	root: string,
	path: string,
	content: string,
	needle: string,
	kind: 'navigate' | 'hover',
	occurrence = 0
): Promise<LanguageAnswer> => {
	let offset = -1;
	for (let found = 0; found <= occurrence; found += 1) {
		offset = content.indexOf(needle, offset + 1);
	}
	if (offset === -1) {
		throw new Error(`test setup: "${needle}" does not occur ${occurrence + 1} time(s) in ${path}`);
	}
	return answerLanguageRequest({ root, path, content, offset: offset + 1, kind }, registry);
};

const navigation = (answer: LanguageAnswer) => {
	if (!answer.supported || answer.kind !== 'navigate') {
		throw new Error(`expected a navigation answer, got ${JSON.stringify(answer)}`);
	}
	return answer;
};

beforeEach(() => {
	registry = new TypeScriptServiceRegistry({ capacity: 2 });
});

afterEach(() => {
	registry.disposeAll();
	for (const root of temporaryRoots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

describe('navigation', () => {
	it('jumps from a usage to the definition in another file', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });

		const answer = navigation(await ask(root, 'src/user.ts', userSource, 'answer)', 'navigate'));

		expect(answer.target).toBe('definition');
		expect(answer.symbol).toBe('answer');
		expect(answer.locations).toEqual([
			expect.objectContaining({
				path: 'src/answer.ts',
				insideRoot: true,
				line: 2,
				column: 14,
				lineText: 'export const answer = 42;'
			})
		]);
	});

	it('lists usages when the definition itself is clicked', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });

		const answer = navigation(
			await ask(root, 'src/answer.ts', answerSource, 'answer =', 'navigate')
		);

		expect(answer.target).toBe('usages');
		expect(answer.locations.map((location) => `${location.path}:${location.line}`)).toEqual([
			'src/user.ts:1',
			'src/user.ts:3'
		]);
	});

	it('uses the unsaved text of the file being edited', async () => {
		const unsaved = `${userSource}\nconst fresh = 1;\nexport const later = fresh + 1;\n`;
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });

		const answer = navigation(await ask(root, 'src/user.ts', unsaved, 'fresh', 'navigate', 1));

		expect(answer.target).toBe('definition');
		expect(answer.locations[0]).toMatchObject({ path: 'src/user.ts', line: 5, column: 7 });
	});

	it('picks up a file changed on disk between requests', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });
		const later = new Date(Date.now() + 5000);
		await ask(root, 'src/user.ts', userSource, 'answer)', 'navigate');

		writeFileSync(join(root, 'src/answer.ts'), `\n\n${answerSource}`);
		utimesSync(join(root, 'src/answer.ts'), later, later);
		const answer = navigation(await ask(root, 'src/user.ts', userSource, 'answer)', 'navigate'));

		expect(answer.locations[0].line).toBe(4);
	});

	it('finds usages in a file created after the project loaded once told about it', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });
		await ask(root, 'src/answer.ts', answerSource, 'answer =', 'navigate');

		writeFileSync(join(root, 'src/extra.ts'), "import { answer } from './answer';\nanswer;\n");
		registry.filesChanged(root);
		const answer = navigation(
			await ask(root, 'src/answer.ts', answerSource, 'answer =', 'navigate')
		);

		expect(answer.locations.map((location) => location.path)).toContain('src/extra.ts');
	});

	it('answers none for a spot with no symbol', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource });

		const answer = navigation(await ask(root, 'src/answer.ts', answerSource, '42', 'navigate'));

		expect(answer.target).toBe('none');
	});
});

describe('hover', () => {
	it('shows the signature, documentation and value of a const', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });

		const answer = await ask(root, 'src/user.ts', userSource, 'answer)', 'hover');

		expect(answer).toEqual({
			supported: true,
			kind: 'hover',
			hover: {
				signature: '(alias) const answer: 42\nimport answer',
				documentation: 'The answer to everything.',
				valuePreview: '42'
			}
		});
	});

	it('leaves out the value for a function', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource, 'src/user.ts': userSource });

		const answer = await ask(root, 'src/user.ts', userSource, 'double(answer', 'hover');

		expect(answer).toMatchObject({
			kind: 'hover',
			hover: {
				signature: expect.stringContaining('double(value: number): number'),
				valuePreview: null
			}
		});
	});
});

describe('files and projects', () => {
	it('reports files without a language service as unsupported', async () => {
		const root = makeProject({ 'src/answer.ts': answerSource });

		const answer = await answerLanguageRequest(
			{ root, path: 'src/tool.py', content: 'answer = 42', offset: 1, kind: 'hover' },
			registry
		);

		expect(answer).toMatchObject({ supported: false });
	});

	it('drops the least recently used project beyond its capacity', async () => {
		const roots = [0, 1, 2].map(() => makeProject({ 'src/answer.ts': answerSource }));

		for (const root of roots) {
			await ask(root, 'src/answer.ts', answerSource, 'answer', 'hover');
		}

		expect(registry.loadedProjectKeys()).toHaveLength(2);
		expect(registry.loadedProjectKeys().some((key) => key.startsWith(roots[0]))).toBe(false);
	});
});

describe('svelte components', () => {
	it('jumps from the script of a component to a TypeScript definition', async () => {
		const root = makeProject(svelteFiles);

		const answer = navigation(
			await ask(root, 'src/Counter.svelte', counterSource, 'double(start', 'navigate')
		);

		expect(answer.target).toBe('definition');
		expect(answer.locations[0]).toMatchObject({ path: 'src/answer.ts', line: 3, column: 17 });
	});

	it('jumps from the template to a const in the script', async () => {
		const root = makeProject(svelteFiles);

		const answer = navigation(
			await ask(root, 'src/Counter.svelte', counterSource, 'total}', 'navigate')
		);

		expect(answer.locations).toEqual([
			expect.objectContaining({
				path: 'src/Counter.svelte',
				line: 5,
				column: 8,
				lineText: '\tconst total = double(start) + answer;'
			})
		]);
	});

	it('shows the type and value of a const used in the template', async () => {
		const root = makeProject(svelteFiles);

		const answer = await ask(root, 'src/Counter.svelte', counterSource, 'label}', 'hover');

		expect(answer).toMatchObject({
			kind: 'hover',
			hover: { signature: 'const label: "Count"', valuePreview: "'Count'" }
		});
	});

	it('opens the component file from a component tag', async () => {
		const root = makeProject(svelteFiles);

		const answer = navigation(
			await ask(root, 'src/App.svelte', appSource, 'Counter start', 'navigate')
		);

		expect(answer.locations.map((location) => location.path)).toContain('src/Counter.svelte');
	});

	it('resolves a .svelte import from a TypeScript file', async () => {
		const root = makeProject(svelteFiles);

		const answer = navigation(
			await ask(root, 'src/use-counter.ts', componentUserSource, 'Counter;', 'navigate')
		);

		expect(answer.locations.map((location) => location.path)).toContain('src/Counter.svelte');
	});

	it('lists usages inside components, at their place in the .svelte source', async () => {
		const root = makeProject(svelteFiles);

		const answer = navigation(
			await ask(root, 'src/answer.ts', answerSource, 'answer =', 'navigate')
		);

		expect(answer.locations.map((location) => `${location.path}:${location.line}`)).toEqual([
			'src/Counter.svelte:2',
			'src/Counter.svelte:5'
		]);
	});

	it('uses unsaved text of a component', async () => {
		const unsaved = counterSource.replace(
			"const label = 'Count';",
			"const label = 'Count';\n\tconst extra = label;"
		);
		const root = makeProject(svelteFiles);

		const answer = navigation(await ask(root, 'src/Counter.svelte', unsaved, 'label;', 'navigate'));

		expect(answer.locations[0]).toMatchObject({ path: 'src/Counter.svelte', line: 4, column: 8 });
	});
});
