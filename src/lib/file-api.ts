import { api, query } from './api';
import type { Eol } from '$lib/server/text-files';

export type FileContents = {
	path: string;
	content: string;
	eol: Eol;
	byteSize: number;
	baseHash: string;
};

export type SaveFileRequest = {
	projectId: string;
	path: string;
	content: string;
	eol: Eol;
	baseHash: string;
	force: boolean;
};

export type SaveOutcome =
	| { kind: 'saved'; baseHash: string; byteSize: number }
	| { kind: 'conflict'; message: string; currentHash: string | null };

type SaveResponseBody = {
	error?: string;
	currentHash?: string | null;
	baseHash?: string;
	byteSize?: number;
};

const readResponseBody = async (response: Response): Promise<SaveResponseBody | null> => {
	try {
		return (await response.json()) as SaveResponseBody;
	} catch {
		return null;
	}
};

const putSave = async (url: string, body: SaveFileRequest): Promise<SaveOutcome> => {
	const response = await fetch(url, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	const payload = await readResponseBody(response);
	if (response.status === 409) {
		return {
			kind: 'conflict',
			message:
				payload?.error ?? `saving ${body.path}: the file changed on disk since it was opened`,
			currentHash: payload?.currentHash ?? null
		};
	}
	if (!response.ok || typeof payload?.baseHash !== 'string') {
		throw new Error(
			payload?.error ??
				`saving ${body.path}: PUT ${url} answered ${response.status} ${response.statusText}`
		);
	}
	return { kind: 'saved', baseHash: payload.baseHash, byteSize: payload.byteSize ?? 0 };
};

export const fileApi = {
	read: (projectId: string, path: string) =>
		api.get<FileContents>(`/api/file${query({ projectId, path })}`),

	saveDiffMember: (request: SaveFileRequest & { range: string }) => putSave('/api/file', request),

	saveProjectFile: (request: SaveFileRequest) => putSave('/api/ide/file', request)
};
