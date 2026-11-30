import { api, query } from './api';
import type { IdeDirectoryListing, IdeTree } from '$lib/server/ide-tree';
import type { EntryChange, EntryKind, EntryRename } from '$lib/server/ide-files';

export const ideApi = {
	tree: (projectId: string) => api.get<IdeTree>(`/api/ide/tree${query({ projectId })}`),

	children: (projectId: string, path: string) =>
		api.get<IdeDirectoryListing>(`/api/ide/tree/children${query({ projectId, path })}`),

	create: (projectId: string, path: string, kind: EntryKind) =>
		api.post<EntryChange>('/api/ide/entries', { projectId, path, kind }),

	rename: (projectId: string, path: string, newPath: string) =>
		api.patch<EntryRename>('/api/ide/entries', { projectId, path, newPath }),

	remove: (projectId: string, path: string) =>
		api.del<EntryChange>(`/api/ide/entries${query({ projectId, path })}`),

	fileHashes: (projectId: string, paths: string[]) =>
		api.post<{ hashes: Record<string, string | null> }>('/api/ide/file-hashes', {
			projectId,
			paths
		})
};
