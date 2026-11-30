import type { RequestHandler } from './$types';
import { route } from '$lib/server/http';
import { buildIdeTree } from '$lib/server/ide-tree';
import { resolveProjectRoot } from '$lib/server/projects';

export const GET: RequestHandler = ({ url }) =>
	route(async () =>
		buildIdeTree(await resolveProjectRoot(url.searchParams.get('projectId') ?? ''))
	);
