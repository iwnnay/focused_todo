import type { RequestHandler } from './$types';
import { readJsonBody, requireJsonRequest, route } from '$lib/server/http';
import { answerLanguageRequest, parseLanguageRequest } from '$lib/server/language-service';
import { resolveProjectRoot } from '$lib/server/projects';

type LanguageRouteBody = Parameters<typeof parseLanguageRequest>[0] & { projectId?: unknown };

export const POST: RequestHandler = ({ request }) =>
	route(async () => {
		const operation = 'looking up code intelligence in the IDE';
		requireJsonRequest(request, operation);
		const body = await readJsonBody<LanguageRouteBody>(request);
		const root = await resolveProjectRoot(typeof body.projectId === 'string' ? body.projectId : '');
		return answerLanguageRequest(parseLanguageRequest(body, root, operation));
	});
