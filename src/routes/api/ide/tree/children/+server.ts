import type { RequestHandler } from './$types';
import { badRequest, route } from '$lib/server/http';
import { listDirectoryChildren } from '$lib/server/ide-tree';
import { resolveProjectRoot } from '$lib/server/projects';

export const GET: RequestHandler = ({ url }) =>
	route(async () => {
		const projectId = url.searchParams.get('projectId') ?? '';
		const path = url.searchParams.get('path') ?? '';
		if (!path) {
			throw badRequest(
				`listing folder contents in project ${projectId || '(this repo)'}: no path was given`
			);
		}
		return listDirectoryChildren(await resolveProjectRoot(projectId), path);
	});
