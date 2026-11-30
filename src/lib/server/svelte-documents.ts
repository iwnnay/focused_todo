import { createRequire } from 'node:module';
import {
	GREATEST_LOWER_BOUND,
	LEAST_UPPER_BOUND,
	TraceMap,
	generatedPositionFor,
	originalPositionFor
} from '@jridgewell/trace-mapping';

type Svelte2Tsx = typeof import('svelte2tsx').svelte2tsx;

export type SvelteTooling = {
	svelte2tsx: Svelte2Tsx;
	version: string;
	shimPaths: string[];
};

type LineColumn = { line: number; column: number };

const typescriptScriptPattern = /<script\b[^>]*\blang\s*=\s*["'](ts|typescript)["']/i;
const shimFiles = ['svelte2tsx/svelte-shims-v4.d.ts', 'svelte2tsx/svelte-jsx-v4.d.ts'];

const messageOf = (caught: unknown): string =>
	caught instanceof Error ? caught.message : String(caught);

export const isSvelteFile = (fileName: string): boolean =>
	fileName.toLowerCase().endsWith('.svelte');

export const loadSvelteTooling = async (): Promise<SvelteTooling | null> => {
	const requireFromHere = createRequire(import.meta.url);
	try {
		const [converter, compiler] = await Promise.all([
			import('svelte2tsx'),
			import('svelte/compiler')
		]);
		return {
			svelte2tsx: converter.svelte2tsx,
			version: compiler.VERSION,
			shimPaths: shimFiles.map((shim) => requireFromHere.resolve(shim))
		};
	} catch (caught) {
		console.warn(
			`loading svelte2tsx for Svelte code intelligence failed, so .svelte files fall back to text search: ${messageOf(caught)}`
		);
		return null;
	}
};

const lineStartsOf = (text: string): number[] => {
	const starts = [0];
	for (let position = 0; position < text.length; position += 1) {
		if (text.charCodeAt(position) === 10) {
			starts.push(position + 1);
		}
	}
	return starts;
};

const lineColumnAt = (lineStarts: readonly number[], offset: number): LineColumn => {
	let low = 0;
	let high = lineStarts.length - 1;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (lineStarts[middle] <= offset) {
			low = middle;
		} else {
			high = middle - 1;
		}
	}
	return { line: low + 1, column: offset - lineStarts[low] };
};

const offsetAt = (lineStarts: readonly number[], position: LineColumn): number | null => {
	const start = lineStarts[position.line - 1];
	return start === undefined ? null : start + position.column;
};

export class SvelteDocument {
	readonly generated: string;
	readonly isTypeScript: boolean;
	private readonly map: TraceMap;
	private readonly source: string;
	private readonly originalLineStarts: number[];
	private readonly generatedLineStarts: number[];

	constructor(
		tooling: SvelteTooling,
		readonly fileName: string,
		readonly original: string
	) {
		const isTypeScript = typescriptScriptPattern.test(original);
		let converted: ReturnType<Svelte2Tsx>;
		try {
			converted = tooling.svelte2tsx(original, {
				filename: fileName,
				isTsFile: isTypeScript,
				mode: 'ts',
				version: tooling.version,
				emitOnTemplateError: true
			});
		} catch (caught) {
			throw new Error(
				`converting ${fileName} to TypeScript with svelte2tsx: ${messageOf(caught)}`,
				{
					cause: caught
				}
			);
		}
		this.isTypeScript = isTypeScript;
		this.generated = converted.code;
		this.map = new TraceMap({ ...converted.map, version: 3 });
		this.source = this.map.sources[0] ?? fileName;
		this.originalLineStarts = lineStartsOf(original);
		this.generatedLineStarts = lineStartsOf(converted.code);
	}

	toGenerated(originalOffset: number): number | null {
		const position = lineColumnAt(this.originalLineStarts, originalOffset);
		const exact = generatedPositionFor(this.map, {
			source: this.source,
			line: position.line,
			column: position.column,
			bias: GREATEST_LOWER_BOUND
		});
		const found =
			exact.line === null
				? generatedPositionFor(this.map, {
						source: this.source,
						line: position.line,
						column: position.column,
						bias: LEAST_UPPER_BOUND
					})
				: exact;
		return found.line === null || found.column === null
			? null
			: offsetAt(this.generatedLineStarts, { line: found.line, column: found.column });
	}

	toOriginal(generatedOffset: number): number | null {
		const position = lineColumnAt(this.generatedLineStarts, generatedOffset);
		const found = originalPositionFor(this.map, {
			line: position.line,
			column: position.column
		});
		return found.line === null || found.column === null
			? null
			: offsetAt(this.originalLineStarts, { line: found.line, column: found.column });
	}

	originalLineColumn(originalOffset: number): LineColumn {
		return lineColumnAt(this.originalLineStarts, originalOffset);
	}

	originalLineText(line: number): string {
		const start = this.originalLineStarts[line - 1] ?? 0;
		const end = this.originalLineStarts[line] ?? this.original.length;
		return this.original.slice(start, end).replace(/\r?\n$/, '');
	}
}
