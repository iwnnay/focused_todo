import { EditorView } from '@codemirror/view';
import { HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';

const monospace = "'Courier New', monospace";

export const editorTheme = (dark: boolean) =>
	EditorView.theme(
		{
			'&': {
				backgroundColor: 'var(--bg-2)',
				color: 'var(--text-2)',
				height: '100%',
				fontSize: '0.8125rem'
			},
			'.cm-scroller': {
				fontFamily: monospace,
				lineHeight: '1.5',
				overflow: 'auto'
			},
			'.cm-content': { caretColor: 'var(--accent)' },
			'.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
			'&.cm-focused .cm-fat-cursor': { background: 'var(--accent-muted)' },
			'&:not(.cm-focused) .cm-fat-cursor': {
				background: 'none',
				outline: '1px solid var(--accent-muted)'
			},
			'.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
				backgroundColor: 'var(--accent-bg)'
			},
			'.cm-selectionMatch': { backgroundColor: 'rgba(250, 220, 80, 0.15)' },
			'.cm-activeLine': { backgroundColor: 'var(--accent-soft)' },
			'.cm-gutters': {
				backgroundColor: 'var(--bg-2)',
				color: 'var(--text-ghost)',
				border: 'none',
				borderRight: '1px solid var(--border-2)'
			},
			'.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-dim)' },
			'.cm-matchingBracket': {
				backgroundColor: 'var(--accent-bg)',
				outline: '1px solid var(--accent-muted)'
			},
			'.cm-panels': {
				backgroundColor: 'var(--surface)',
				color: 'var(--text-2)',
				borderTop: '1px solid var(--border)',
				fontFamily: monospace
			},
			'.cm-panels-top': {
				borderTop: 'none',
				borderBottom: '1px solid var(--border)'
			},
			'.cm-panel.cm-search input, .cm-panel.cm-search button': {
				fontFamily: monospace,
				fontSize: '0.75rem'
			},
			'.cm-panel.cm-search input.cm-textfield': {
				backgroundColor: 'var(--bg)',
				color: 'var(--text)',
				border: '1px solid var(--border)',
				borderRadius: '4px'
			},
			'.cm-panel.cm-search button.cm-button': {
				backgroundImage: 'none',
				backgroundColor: 'var(--surface-2)',
				color: 'var(--text-2)',
				border: '1px solid var(--border)',
				borderRadius: '4px'
			},
			'.cm-searchMatch': {
				backgroundColor: 'var(--diff-highlight-bg)',
				outline: '1px solid var(--diff-highlight-outline)'
			},
			'.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--accent-muted)' },
			'.cm-vim-panel input': {
				color: 'var(--text)',
				fontFamily: monospace
			},
			'.cm-query-match': {
				backgroundColor: 'var(--diff-highlight-bg)',
				outline: '1px solid var(--diff-highlight-outline)',
				borderRadius: '2px'
			},
			'.cm-reveal-line': {
				backgroundColor: 'var(--accent-bg)',
				transition: 'background-color 0.6s'
			},
			'.cm-tooltip': {
				backgroundColor: 'var(--surface)',
				color: 'var(--text-2)',
				border: '1px solid var(--border)',
				borderRadius: '6px',
				boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)'
			},
			'.cm-code-hover': {
				maxWidth: '640px',
				maxHeight: '320px',
				overflow: 'auto',
				padding: '0.375rem 0.625rem',
				fontSize: '0.75rem'
			},
			'.cm-code-hover-signature': {
				margin: '0',
				fontFamily: monospace,
				whiteSpace: 'pre-wrap',
				color: 'var(--text)'
			},
			'.cm-code-hover-value': {
				margin: '0.25rem 0 0',
				fontFamily: monospace,
				whiteSpace: 'pre-wrap',
				color: 'var(--editor-string)'
			},
			'.cm-code-hover-documentation': {
				margin: '0.375rem 0 0',
				paddingTop: '0.375rem',
				borderTop: '1px solid var(--border)',
				whiteSpace: 'pre-wrap',
				color: 'var(--text-muted)'
			}
		},
		{ dark }
	);

export const documentPrefersDark = (): boolean =>
	getComputedStyle(document.documentElement).colorScheme !== 'light';

export const editorHighlightStyle = HighlightStyle.define([
	{ tag: tags.keyword, color: 'var(--editor-keyword)' },
	{ tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--editor-string)' },
	{ tag: tags.comment, color: 'var(--text-ghost)', fontStyle: 'italic' },
	{ tag: [tags.number, tags.bool, tags.null], color: 'var(--editor-number)' },
	{
		tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
		color: 'var(--editor-function)'
	},
	{ tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--editor-type)' },
	{ tag: [tags.propertyName, tags.attributeName], color: 'var(--editor-property)' },
	{ tag: [tags.operator, tags.punctuation, tags.bracket], color: 'var(--text-dim)' },
	{ tag: [tags.variableName, tags.definition(tags.variableName)], color: 'var(--text-2)' },
	{ tag: tags.tagName, color: 'var(--editor-keyword)' },
	{ tag: tags.heading, color: 'var(--text)', fontWeight: 'bold' },
	{ tag: tags.link, color: 'var(--editor-type)', textDecoration: 'underline' },
	{ tag: tags.invalid, color: 'var(--accent)' }
]);
