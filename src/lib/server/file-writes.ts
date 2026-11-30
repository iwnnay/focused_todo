import { MAX_EDITABLE_FILE_BYTES } from '$lib/constants';
import { ApiError, badRequest } from './http';
import type { Eol } from './text-files';

export type SaveRequest = {
	projectId: string;
	path: string;
	content: string;
	eol: Eol;
	baseHash: string;
	force: boolean;
};

type SaveBody = {
	projectId?: unknown;
	path?: unknown;
	content?: unknown;
	eol?: unknown;
	baseHash?: unknown;
	force?: unknown;
};

export const parseSaveRequest = (body: unknown, operation: string): SaveRequest => {
	const fields = (typeof body === 'object' && body !== null ? body : {}) as SaveBody;
	const path = typeof fields.path === 'string' ? fields.path : '';
	const content = fields.content;
	const eol = fields.eol;
	const force = fields.force === true;
	const baseHash = typeof fields.baseHash === 'string' ? fields.baseHash : null;
	if (!path) {
		throw badRequest(`${operation}: no path was provided`);
	}
	if (typeof content !== 'string') {
		throw badRequest(`${operation} "${path}": request body has no string "content" field`);
	}
	if (content.includes('\0')) {
		throw badRequest(
			`${operation} "${path}": content contains NUL bytes; refusing to write binary`
		);
	}
	if (eol !== 'crlf' && eol !== 'lf') {
		throw badRequest(
			`${operation} "${path}": "eol" must be "crlf" or "lf", got ${JSON.stringify(eol)}`
		);
	}
	if (!force && baseHash === null) {
		throw badRequest(
			`${operation} "${path}": request body has no "baseHash" and "force" is not set`
		);
	}
	const byteSize = Buffer.byteLength(content, 'utf8');
	if (byteSize > MAX_EDITABLE_FILE_BYTES) {
		throw new ApiError(
			`${operation} "${path}": content is ${byteSize} bytes, which exceeds the ` +
				`editor limit of ${MAX_EDITABLE_FILE_BYTES} bytes`,
			413
		);
	}
	return {
		projectId: typeof fields.projectId === 'string' ? fields.projectId : '',
		path,
		content,
		eol,
		baseHash: baseHash ?? '',
		force
	};
};
