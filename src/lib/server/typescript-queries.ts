import type TypeScript from 'typescript';
import type { HoverContent } from '$lib/components/code-editor/code-editor-binding';
import {
	relativeToRoot,
	isInsideRoot,
	type TypeScriptProject,
	type UnmappedPolicy
} from './typescript-service';

export type LanguageLocation = {
	path: string;
	insideRoot: boolean;
	line: number;
	column: number;
	endLine: number;
	endColumn: number;
	lineText: string;
};

export type NavigationTarget = 'definition' | 'definitions' | 'usages' | 'none';

export type NavigationAnswer = {
	symbol: string;
	target: NavigationTarget;
	locations: LanguageLocation[];
	truncated: boolean;
};

type SpanInFile = { fileName: string; textSpan: TypeScript.TextSpan };

const usageLimit = 500;
const valuePreviewLimit = 300;

const clip = (text: string, limit: number): string =>
	text.length > limit ? `${text.slice(0, limit)}…` : text;

const spanContains = (span: TypeScript.TextSpan, offset: number): boolean =>
	offset >= span.start && offset <= span.start + span.length;

const locationOf = (
	project: TypeScriptProject,
	program: TypeScript.Program,
	entry: SpanInFile,
	unmapped: UnmappedPolicy
): LanguageLocation | null => {
	const start = project.locate(program, entry.fileName, entry.textSpan.start, unmapped);
	const end = project.locate(
		program,
		entry.fileName,
		entry.textSpan.start + entry.textSpan.length,
		'drop'
	);
	if (!start) {
		return null;
	}
	return {
		path: relativeToRoot(project.root, entry.fileName),
		insideRoot: isInsideRoot(project.root, entry.fileName),
		line: start.line,
		column: start.column,
		endLine: end?.line ?? start.line,
		endColumn: end && end.line >= start.line ? end.column : start.column + entry.textSpan.length,
		lineText: start.lineText
	};
};

const uniqueBy = <Item>(items: readonly Item[], identityOf: (item: Item) => string): Item[] => {
	const seen = new Set<string>();
	return items.filter((item) => {
		const identity = identityOf(item);
		if (seen.has(identity)) {
			return false;
		}
		seen.add(identity);
		return true;
	});
};

const byPosition = (first: LanguageLocation, second: LanguageLocation): number =>
	first.path.localeCompare(second.path) || first.line - second.line || first.column - second.column;

const locationsOf = (
	project: TypeScriptProject,
	program: TypeScript.Program,
	entries: readonly SpanInFile[],
	unmapped: UnmappedPolicy
): LanguageLocation[] =>
	uniqueBy(
		entries
			.map((entry) => locationOf(project, program, entry, unmapped))
			.filter((location): location is LanguageLocation => location !== null),
		(location) => `${location.path}:${location.line}:${location.column}`
	);

const usagesAt = (
	project: TypeScriptProject,
	fileName: string,
	offset: number
): { entries: SpanInFile[]; truncated: boolean } => {
	const currentKey = project.keyOf(fileName);
	const referenced = project.service.findReferences(fileName, offset) ?? [];
	const entries = referenced
		.flatMap((symbol) => symbol.references)
		.filter(
			(reference) =>
				!(
					project.keyOf(reference.fileName) === currentKey &&
					spanContains(reference.textSpan, offset)
				)
		);
	return { entries: entries.slice(0, usageLimit), truncated: entries.length > usageLimit };
};

export const navigateFrom = (
	project: TypeScriptProject,
	fileName: string,
	offset: number
): NavigationAnswer => {
	const currentKey = project.keyOf(fileName);
	const found = project.service.getDefinitionAndBoundSpan(fileName, offset);
	const definitions = uniqueBy(
		found?.definitions ?? [],
		(definition) => `${project.keyOf(definition.fileName)}:${definition.textSpan.start}`
	);
	const symbol = found
		? project
				.scriptText(fileName)
				.slice(found.textSpan.start, found.textSpan.start + found.textSpan.length)
		: '';
	const onDefinition = definitions.some(
		(definition) =>
			project.keyOf(definition.fileName) === currentKey && spanContains(definition.textSpan, offset)
	);
	const program = project.program();
	if (definitions.length === 0) {
		return { symbol, target: 'none', locations: [], truncated: false };
	}
	if (onDefinition) {
		const usages = usagesAt(project, fileName, offset);
		return {
			symbol,
			target: 'usages',
			locations: locationsOf(project, program, usages.entries, 'drop').sort(byPosition),
			truncated: usages.truncated
		};
	}
	const locations = locationsOf(project, program, definitions, 'fileStart');
	return {
		symbol,
		target: locations.length === 1 ? 'definition' : locations.length === 0 ? 'none' : 'definitions',
		locations,
		truncated: false
	};
};

const deepestNodeAt = (
	typescript: TypeScriptProject['typescript'],
	sourceFile: TypeScript.SourceFile,
	position: number
): TypeScript.Node => {
	let found: TypeScript.Node = sourceFile;
	const visit = (node: TypeScript.Node): void => {
		if (position >= node.getStart(sourceFile) && position < node.getEnd()) {
			found = node;
			typescript.forEachChild(node, visit);
		}
	};
	typescript.forEachChild(sourceFile, visit);
	return found;
};

const constValueAt = (
	project: TypeScriptProject,
	fileName: string,
	offset: number
): string | null => {
	const typescript = project.typescript;
	const program = project.program();
	const definition = project.service.getDefinitionAtPosition(fileName, offset)?.[0];
	const sourceFile = definition ? program.getSourceFile(definition.fileName) : undefined;
	const node =
		definition && sourceFile
			? deepestNodeAt(typescript, sourceFile, definition.textSpan.start)
			: null;
	const declaration = node?.parent;
	if (
		!node ||
		!sourceFile ||
		!declaration ||
		!typescript.isIdentifier(node) ||
		!typescript.isVariableDeclaration(declaration) ||
		declaration.name !== node ||
		!declaration.initializer ||
		(typescript.getCombinedNodeFlags(declaration) & typescript.NodeFlags.Const) === 0
	) {
		return null;
	}
	return clip(declaration.initializer.getText(sourceFile), valuePreviewLimit);
};

const tagText = (
	typescript: TypeScriptProject['typescript'],
	tag: TypeScript.JSDocTagInfo
): string => {
	const text = tag.text ? typescript.displayPartsToString(tag.text) : '';
	return text ? `@${tag.name} ${text}` : `@${tag.name}`;
};

export const hoverAt = (
	project: TypeScriptProject,
	fileName: string,
	offset: number
): HoverContent | null => {
	const typescript = project.typescript;
	const info = project.service.getQuickInfoAtPosition(fileName, offset);
	if (!info) {
		return null;
	}
	return {
		signature: typescript.displayPartsToString(info.displayParts),
		documentation: [
			typescript.displayPartsToString(info.documentation),
			...(info.tags ?? []).map((tag) => tagText(typescript, tag))
		]
			.filter(Boolean)
			.join('\n'),
		valuePreview: constValueAt(project, fileName, offset)
	};
};
