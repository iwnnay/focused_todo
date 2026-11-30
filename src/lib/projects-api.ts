import { api } from './api';
import type { Project, ProjectChangeSummary, ProjectDraft } from './types';

const projectUrl = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}`;

export const projectsApi = {
	list: () => api.get<Project[]>('/api/projects'),
	changes: () => api.get<ProjectChangeSummary>('/api/projects/changes'),
	create: (draft: ProjectDraft) => api.post<Project>('/api/projects', draft),
	update: (projectId: string, draft: ProjectDraft) =>
		api.patch<Project>(projectUrl(projectId), draft),
	remove: (projectId: string) => api.del(projectUrl(projectId))
};
