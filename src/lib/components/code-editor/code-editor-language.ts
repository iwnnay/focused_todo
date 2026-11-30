import { Compartment, type Extension } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { markdown } from '@codemirror/lang-markdown';

export const languageCompartment = new Compartment();

export const languageForPath = (filePath: string): Extension => {
	const fileExtension = filePath.split('.').at(-1)?.toLowerCase() ?? '';
	switch (fileExtension) {
		case 'ts':
		case 'mts':
		case 'cts':
			return javascript({ typescript: true });
		case 'tsx':
			return javascript({ typescript: true, jsx: true });
		case 'js':
		case 'mjs':
		case 'cjs':
		case 'jsx':
			return javascript({ jsx: true });
		case 'svelte':
		case 'html':
		case 'htm':
			return html();
		case 'css':
			return css();
		case 'json':
			return json();
		case 'py':
			return python();
		case 'sql':
			return sql();
		case 'md':
		case 'markdown':
			return markdown();
		default:
			return [];
	}
};
