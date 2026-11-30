export type ChangeKind =
	| 'added'
	| 'modified'
	| 'deleted'
	| 'renamed'
	| 'copied'
	| 'type-changed'
	| 'untracked'
	| 'conflicted';

export type GitFileStatus = {
	staged: ChangeKind | null;
	unstaged: ChangeKind | null;
	originalPath: string | null;
};

const conflictCodes = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

const kindByCode: Record<string, ChangeKind> = {
	M: 'modified',
	A: 'added',
	D: 'deleted',
	R: 'renamed',
	C: 'copied',
	T: 'type-changed'
};

const statusOf = (code: string, originalPath: string | null): GitFileStatus => {
	if (code === '??') {
		return { staged: null, unstaged: 'untracked', originalPath: null };
	}
	if (conflictCodes.has(code)) {
		return { staged: 'conflicted', unstaged: 'conflicted', originalPath };
	}
	return {
		staged: kindByCode[code[0]] ?? null,
		unstaged: kindByCode[code[1]] ?? null,
		originalPath
	};
};

export const parsePorcelainStatus = (stdout: string): Map<string, GitFileStatus> => {
	const fields = stdout.split('\0');
	const statuses = new Map<string, GitFileStatus>();
	let index = 0;
	while (index < fields.length) {
		const field = fields[index];
		const code = field.slice(0, 2);
		const path = field.slice(3);
		const carriesOriginal = /[RC]/.test(code) && code !== '??';
		const originalPath = carriesOriginal ? (fields[index + 1] ?? null) : null;
		index += carriesOriginal ? 2 : 1;
		if (field.length >= 4) {
			statuses.set(path, statusOf(code, originalPath));
		}
	}
	return statuses;
};
