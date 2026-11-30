import { api, query } from './api';
import type { CodeSearchResult } from '$lib/server/code-search';

export const codeSearchApi = {
	search: (projectId: string, text: string, includeTests: boolean) =>
		api.get<CodeSearchResult & { root: string }>(
			`/api/code-search${query({ projectId, query: text, includeTests: includeTests ? '1' : '' })}`
		)
};
