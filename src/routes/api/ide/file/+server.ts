import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseSaveRequest } from '$lib/server/file-writes';
import { jsonError, readJsonBody, requireJsonRequest } from '$lib/server/http';
import { resolveWritablePath } from '$lib/server/ide-files';
import { resolveProjectRoot } from '$lib/server/projects';
import { saveTextFile } from '$lib/server/text-files';

export const PUT: RequestHandler = async ({ request }) => {
	const operation = 'saving file from the IDE';
	try {
		requireJsonRequest(request, operation);
		const save = parseSaveRequest(await readJsonBody(request), operation);
		const root = await resolveProjectRoot(save.projectId);
		const result = saveTextFile({
			absolutePath: resolveWritablePath(root, save.path, `${operation} "${save.path}"`),
			content: save.content,
			eol: save.eol,
			baseHash: save.baseHash,
			force: save.force
		});
		if (result.status === 'conflict') {
			return json({ error: result.reason, currentHash: result.currentHash }, { status: 409 });
		}
		return json({ baseHash: result.baseHash, byteSize: result.byteSize });
	} catch (caught) {
		return jsonError(caught);
	}
};
