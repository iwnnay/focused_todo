import { runGitAsync } from './git-async';
import { listProjects } from './projects';
import type { ProjectChangeSummary } from '$lib/types';

type ChangeCheck = { changed: boolean; failure: string | null };

const statusTimeoutMilliseconds = 10_000;
const notRepositoryPattern = /not a git repository/i;

export const hasUncommittedChanges = async (root: string): Promise<ChangeCheck> => {
	const outcome = await runGitAsync(
		['status', '--porcelain=v1', '-z', '--untracked-files=normal'],
		root,
		'checking for uncommitted changes',
		statusTimeoutMilliseconds
	);
	if (outcome.failure) {
		return {
			changed: false,
			failure: notRepositoryPattern.test(outcome.output) ? null : outcome.failure
		};
	}
	return { changed: outcome.stdout.length > 0, failure: null };
};

export const summarizeProjectChanges = async (
	projects: readonly { id: string; path: string }[],
	appRoot: string
): Promise<ProjectChangeSummary> => {
	const [appRootCheck, ...projectChecks] = await Promise.all([
		hasUncommittedChanges(appRoot),
		...projects.map((entry) => hasUncommittedChanges(entry.path))
	]);
	const failures = [appRootCheck, ...projectChecks]
		.map((check) => check.failure)
		.filter((failure): failure is string => failure !== null);
	for (const failure of failures) {
		console.warn(failure);
	}
	return {
		changedProjectIds: projects
			.filter((_entry, index) => projectChecks[index].changed)
			.map((entry) => entry.id),
		appRootChanged: appRootCheck.changed,
		failures
	};
};

export const readProjectChanges = async (): Promise<ProjectChangeSummary> =>
	summarizeProjectChanges(await listProjects(), process.cwd());
