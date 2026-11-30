import type { RequestHandler } from './$types';
import { badRequest, readJsonBody, requireJsonRequest, route } from '$lib/server/http';
import { createEntry, deleteEntry, renameEntry } from '$lib/server/ide-files';
import { resolveProjectRoot } from '$lib/server/projects';
import { typescriptServices } from '$lib/server/typescript-service';

type CreateBody = { projectId?: unknown; path?: unknown; kind?: unknown };
type RenameBody = { projectId?: unknown; path?: unknown; newPath?: unknown };

const stringField = (value: unknown): string => (typeof value === 'string' ? value : '');

const announced = <T>(root: string, change: T): T => {
	typescriptServices.filesChanged(root);
	return change;
};

export const POST: RequestHandler = ({ request }) =>
	route(
		async () => {
			const operation = 'creating a file or folder in the IDE';
			requireJsonRequest(request, operation);
			const body = await readJsonBody<CreateBody>(request);
			const kind = body.kind;
			if (kind !== 'file' && kind !== 'directory') {
				throw badRequest(
					`${operation}: "kind" must be "file" or "directory", got ${JSON.stringify(kind)}`
				);
			}
			const root = await resolveProjectRoot(stringField(body.projectId));
			return announced(root, createEntry({ root, path: stringField(body.path), kind }));
		},
		{ status: 201 }
	);

export const PATCH: RequestHandler = ({ request }) =>
	route(async () => {
		requireJsonRequest(request, 'renaming a file or folder in the IDE');
		const body = await readJsonBody<RenameBody>(request);
		const root = await resolveProjectRoot(stringField(body.projectId));
		return announced(
			root,
			renameEntry({ root, path: stringField(body.path), newPath: stringField(body.newPath) })
		);
	});

export const DELETE: RequestHandler = ({ url }) =>
	route(async () => {
		const root = await resolveProjectRoot(url.searchParams.get('projectId') ?? '');
		return announced(root, deleteEntry({ root, path: url.searchParams.get('path') ?? '' }));
	});
