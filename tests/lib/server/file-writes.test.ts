import { describe, expect, it } from 'vitest';
import { MAX_EDITABLE_FILE_BYTES } from '$lib/constants';
import { parseSaveRequest } from '$lib/server/file-writes';
import { ApiError } from '$lib/server/http';

const valid = {
	projectId: 'project-1',
	path: 'src/main.ts',
	content: 'export {};\n',
	eol: 'lf',
	baseHash: 'abc123'
};

const withoutField = (field: keyof typeof valid): Record<string, string> =>
	Object.fromEntries(Object.entries(valid).filter(([key]) => key !== field));

const failureOf = (body: unknown): ApiError => {
	try {
		parseSaveRequest(body, 'saving');
	} catch (caught) {
		if (caught instanceof ApiError) {
			return caught;
		}
		throw caught;
	}
	throw new Error('parseSaveRequest accepted a body it should have refused');
};

describe('parseSaveRequest', () => {
	it('accepts a complete body and defaults force to false', () => {
		expect(parseSaveRequest(valid, 'saving')).toEqual({ ...valid, force: false });
	});

	it('accepts a forced save without a base hash', () => {
		expect(parseSaveRequest({ ...withoutField('baseHash'), force: true }, 'saving')).toMatchObject({
			baseHash: '',
			force: true
		});
	});

	it('treats a missing project id as this repository', () => {
		expect(parseSaveRequest(withoutField('projectId'), 'saving').projectId).toBe('');
	});

	it.each([
		['no path', { ...valid, path: '' }, /no path/],
		['no content', { ...valid, content: undefined }, /no string "content"/],
		['binary content', { ...valid, content: 'a\0b' }, /NUL bytes/],
		['an unknown line ending', { ...valid, eol: 'cr' }, /"eol" must be/],
		['no base hash and no force', { ...valid, baseHash: undefined }, /no "baseHash"/]
	])('refuses a body with %s', (_label, body, message) => {
		const failure = failureOf(body);

		expect(failure.status).toBe(400);
		expect(failure.message).toMatch(message);
	});

	it('answers 413 for content over the editor limit', () => {
		const failure = failureOf({ ...valid, content: 'x'.repeat(MAX_EDITABLE_FILE_BYTES + 1) });

		expect(failure.status).toBe(413);
	});

	it('names the file in its messages', () => {
		expect(failureOf({ ...valid, eol: 'cr' }).message).toContain('src/main.ts');
	});
});
