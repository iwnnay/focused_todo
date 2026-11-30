import { extname } from 'node:path';
import type { HoverContent } from '$lib/components/code-editor/code-editor-binding';
import { badRequest } from './http';
import { resolveSafePath } from './paths';
import { hoverAt, navigateFrom, type NavigationAnswer } from './typescript-queries';
import {
	typescriptExtensions,
	typescriptServices,
	type TypeScriptServiceRegistry
} from './typescript-service';

export type LanguageRequestKind = 'navigate' | 'hover';

export type LanguageRequest = {
	root: string;
	path: string;
	content: string;
	offset: number;
	kind: LanguageRequestKind;
};

export type LanguageAnswer =
	| { supported: false; reason: string }
	| ({ supported: true; kind: 'navigate' } & NavigationAnswer)
	| { supported: true; kind: 'hover'; hover: HoverContent | null };

type LanguageBody = {
	path?: unknown;
	content?: unknown;
	offset?: unknown;
	kind?: unknown;
};

const contentLimit = 4 * 1024 * 1024;

export const parseLanguageRequest = (
	body: LanguageBody,
	root: string,
	operation: string
): LanguageRequest => {
	const { path, content, offset, kind } = body;
	if (typeof path !== 'string' || !path) {
		throw badRequest(`${operation}: "path" must be a file path inside the project`);
	}
	if (typeof content !== 'string' || content.length > contentLimit) {
		throw badRequest(
			`${operation} for "${path}": "content" must be the file's text, at most ${contentLimit} characters`
		);
	}
	if (
		typeof offset !== 'number' ||
		!Number.isInteger(offset) ||
		offset < 0 ||
		offset > content.length
	) {
		throw badRequest(
			`${operation} for "${path}": "offset" must be a position between 0 and ${content.length}, got ${JSON.stringify(offset)}`
		);
	}
	if (kind !== 'navigate' && kind !== 'hover') {
		throw badRequest(
			`${operation} for "${path}": "kind" must be "navigate" or "hover", got ${JSON.stringify(kind)}`
		);
	}
	return { root, path, content, offset, kind };
};

const unsupported = (reason: string): LanguageAnswer => ({ supported: false, reason });

export const answerLanguageRequest = async (
	request: LanguageRequest,
	registry: TypeScriptServiceRegistry = typescriptServices
): Promise<LanguageAnswer> => {
	const absoluteFile = resolveSafePath(request.root, request.path);
	const extension = extname(absoluteFile).toLowerCase();
	const isSvelte = extension === '.svelte';
	if (!typescriptExtensions.has(extension) && !isSvelte) {
		return unsupported(`no language service for ${extension || 'files without an extension'} yet`);
	}
	const project = await registry.projectFor(request.root, absoluteFile);
	if (isSvelte && !project.svelte) {
		return unsupported('svelte2tsx could not be loaded, so .svelte files use text search');
	}
	project.beginRequest(absoluteFile, request.content);
	const problem = project.svelteProblem(absoluteFile);
	const scriptOffset = problem ? null : project.toScriptOffset(absoluteFile, request.offset);
	if (problem) {
		return unsupported(problem);
	}
	try {
		if (request.kind === 'hover') {
			return {
				supported: true,
				kind: 'hover',
				hover: scriptOffset === null ? null : hoverAt(project, absoluteFile, scriptOffset)
			};
		}
		return {
			supported: true,
			kind: 'navigate',
			...(scriptOffset === null
				? { symbol: '', target: 'none', locations: [], truncated: false }
				: navigateFrom(project, absoluteFile, scriptOffset))
		};
	} catch (caught) {
		throw new Error(
			`asking TypeScript for ${request.kind} at offset ${request.offset} of "${request.path}": ` +
				(caught instanceof Error ? caught.message : String(caught)),
			{ cause: caught }
		);
	}
};
