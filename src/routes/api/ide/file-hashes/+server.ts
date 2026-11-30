import type { RequestHandler } from './$types';
import { badRequest, readJsonBody, requireJsonRequest, route } from '$lib/server/http';
import { hashOpenFiles } from '$lib/server/ide-files';
import { resolveProjectRoot } from '$lib/server/projects';

type HashBody = { projectId?: unknown; paths?: unknown };

export const POST: RequestHandler = ({ request }) =>
	route(async () => {
		const operation = 'checking open files for changes on disk';
		requireJsonRequest(request, operation);
		const body = await readJsonBody<HashBody>(request);
		const paths = Array.isArray(body.paths) ? body.paths : null;
		if (!paths || paths.some((path) => typeof path !== 'string')) {
			throw badRequest(`${operation}: "paths" must be an array of file paths`);
		}
		return {
			hashes: hashOpenFiles({
				root: await resolveProjectRoot(typeof body.projectId === 'string' ? body.projectId : ''),
				paths: paths as string[]
			})
		};
	});
