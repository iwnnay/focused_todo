import type { ChangeKind, GitFileStatus } from '$lib/server/git-status';

export type GitTone =
	| 'clean'
	| 'added'
	| 'modified'
	| 'renamed'
	| 'deleted'
	| 'untracked'
	| 'conflicted'
	| 'ignored';

export type GitDisplay = {
	tone: GitTone;
	stagedLetter: string | null;
	unstagedLetter: string | null;
	title: string;
};

const letterOf: Record<ChangeKind, string> = {
	added: 'A',
	modified: 'M',
	deleted: 'D',
	renamed: 'R',
	copied: 'C',
	'type-changed': 'T',
	untracked: 'U',
	conflicted: '!'
};

const toneOf: Record<ChangeKind, GitTone> = {
	added: 'added',
	modified: 'modified',
	deleted: 'deleted',
	renamed: 'renamed',
	copied: 'added',
	'type-changed': 'modified',
	untracked: 'untracked',
	conflicted: 'conflicted'
};

const tonePrecedence: GitTone[] = [
	'conflicted',
	'deleted',
	'untracked',
	'added',
	'renamed',
	'modified'
];

const describeKind = (kind: ChangeKind): string => kind.replace('-', ' ');

const titleOf = (status: GitFileStatus): string => {
	const parts: string[] = [];
	if (status.staged === 'conflicted') {
		return 'Merge conflict';
	}
	if (status.unstaged === 'untracked') {
		return 'Untracked';
	}
	if (status.staged) {
		parts.push(`Staged: ${describeKind(status.staged)}`);
	}
	if (status.unstaged) {
		parts.push(`Not staged: ${describeKind(status.unstaged)}`);
	}
	if (status.originalPath) {
		parts.push(`from ${status.originalPath}`);
	}
	return parts.join(' · ');
};

export const displayStateOf = (
	status: GitFileStatus | undefined,
	flags: { ignored: boolean; missing: boolean }
): GitDisplay => {
	const kinds = status
		? [status.unstaged, status.staged].filter((kind): kind is ChangeKind => kind !== null)
		: [];
	const tones = kinds.map((kind) => toneOf[kind]);
	const tone = tonePrecedence.find((candidate) => tones.includes(candidate)) ?? 'clean';
	if (flags.ignored) {
		return {
			tone: 'ignored',
			stagedLetter: null,
			unstagedLetter: null,
			title: 'Ignored by .gitignore'
		};
	}
	if (!status) {
		return flags.missing
			? { tone: 'deleted', stagedLetter: null, unstagedLetter: 'D', title: 'Deleted' }
			: { tone: 'clean', stagedLetter: null, unstagedLetter: null, title: '' };
	}
	return {
		tone: flags.missing ? 'deleted' : tone,
		stagedLetter: status.staged && status.staged !== 'conflicted' ? letterOf[status.staged] : null,
		unstagedLetter: status.unstaged ? letterOf[status.unstaged] : null,
		title: titleOf(status)
	};
};
