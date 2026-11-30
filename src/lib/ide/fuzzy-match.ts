export type FuzzyMatch = { path: string; score: number; positions: number[] };

export type QuickOpenQuery = { text: string; line: number | null };

const consecutiveBonus = 6;
const boundaryBonus = 8;
const basenameStartBonus = 12;
const basenameOnlyBonus = 25;
const lengthPenalty = 0.05;
const boundaryCharacters = new Set(['/', '-', '_', '.', ' ']);

export const parseQuickOpenQuery = (raw: string): QuickOpenQuery => {
	const trimmed = raw.trim();
	const withLine = /^(.*?):(\d+)$/.exec(trimmed);
	return withLine
		? { text: withLine[1], line: Number(withLine[2]) }
		: { text: trimmed, line: null };
};

const isBoundary = (path: string, index: number): boolean => {
	const previous = path[index - 1];
	const character = path[index];
	if (index === 0 || boundaryCharacters.has(previous)) {
		return true;
	}
	return character !== character.toLowerCase() && previous === previous.toLowerCase();
};

const subsequencePositions = (query: string, path: string, startIndex: number): number[] | null => {
	const lowerPath = path.toLowerCase();
	const positions: number[] = [];
	let searchFrom = startIndex;
	for (const character of query.toLowerCase()) {
		const found = lowerPath.indexOf(character, searchFrom);
		if (found === -1) {
			return null;
		}
		positions.push(found);
		searchFrom = found + 1;
	}
	return positions;
};

const scorePositions = (path: string, positions: number[], basenameStart: number): number => {
	let score = 0;
	positions.forEach((position, positionIndex) => {
		score += 1;
		if (positionIndex > 0 && positions[positionIndex - 1] === position - 1) {
			score += consecutiveBonus;
		}
		if (isBoundary(path, position)) {
			score += boundaryBonus;
		}
		if (position === basenameStart) {
			score += basenameStartBonus;
		}
	});
	return score - path.length * lengthPenalty;
};

export const fuzzyMatch = (query: string, path: string): FuzzyMatch | null => {
	const basenameStart = path.lastIndexOf('/') + 1;
	const inBasename = query.includes('/') ? null : subsequencePositions(query, path, basenameStart);
	const positions = inBasename ?? subsequencePositions(query, path, 0);
	if (!query) {
		return { path, score: -path.length * lengthPenalty, positions: [] };
	}
	if (!positions) {
		return null;
	}
	return {
		path,
		score: scorePositions(path, positions, basenameStart) + (inBasename ? basenameOnlyBonus : 0),
		positions
	};
};

export const rankPaths = (query: string, paths: readonly string[], limit: number): FuzzyMatch[] => {
	const matches: FuzzyMatch[] = [];
	for (const path of paths) {
		const match = fuzzyMatch(query, path);
		if (match) {
			matches.push(match);
		}
	}
	return matches
		.sort(
			(first, second) =>
				second.score - first.score ||
				first.path.length - second.path.length ||
				first.path.localeCompare(second.path)
		)
		.slice(0, limit);
};
