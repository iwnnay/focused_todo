import {
	EditorView,
	keymap,
	lineNumbers,
	drawSelection,
	highlightActiveLine,
	highlightActiveLineGutter
} from '@codemirror/view';
import {
	EditorSelection,
	EditorState,
	Transaction,
	type ChangeSet,
	type StateEffect,
	type TransactionSpec
} from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { vim } from '@replit/codemirror-vim';
import {
	bindingCompartment,
	editorBindingFacet,
	externalUpdate,
	type CodeEditorCallbacks,
	type EditorDocument,
	type EditorLocation,
	type EditorReveal
} from './code-editor-binding';
import { languageCompartment, languageForPath } from './code-editor-language';
import { documentPrefersDark, editorHighlightStyle, editorTheme } from './code-editor-theme';
import { installVimIntegration } from './code-editor-vim';
import {
	callbackListener,
	clipboardBridge,
	definitionClick,
	definitionHover,
	editorShortcuts,
	isStateDirty,
	locationAt,
	markSavedEffect,
	queryHighlight,
	queryHighlightCompartment,
	readOnlyCompartment,
	readOnlyExtension,
	revealLineEffect,
	revealLineField,
	savedDocumentField
} from './code-editor-features';

export type EditorSnapshot = { state: EditorState; scroll: StateEffect<unknown> | null };

export type CodeEditorHandle = {
	view: EditorView;
	swapState: (next: EditorSnapshot) => EditorSnapshot;
	reveal: (location: EditorReveal) => void;
	focus: () => void;
	destroy: () => void;
};

const revealHighlightMilliseconds = 1500;

export { isStateDirty, locationAt };

export const createEditorState = (options: {
	file: EditorDocument;
	callbacks: () => CodeEditorCallbacks;
	highlightTerm: string | null;
}): EditorState => {
	const { file, callbacks, highlightTerm } = options;
	installVimIntegration();
	return EditorState.create({
		doc: file.doc,
		extensions: [
			editorShortcuts,
			definitionClick,
			clipboardBridge,
			vim({ status: true }),
			lineNumbers(),
			history(),
			drawSelection(),
			highlightActiveLine(),
			highlightActiveLineGutter(),
			highlightSelectionMatches(),
			search({ top: true }),
			indentOnInput(),
			bracketMatching(),
			syntaxHighlighting(editorHighlightStyle, { fallback: true }),
			languageCompartment.of(languageForPath(file.filePath)),
			readOnlyCompartment.of(readOnlyExtension(file.readOnly)),
			queryHighlightCompartment.of(queryHighlight(highlightTerm)),
			bindingCompartment.of(editorBindingFacet.of({ key: file.key, callbacks })),
			file.savedDoc !== undefined && file.savedDoc !== file.doc
				? savedDocumentField.init((state) => ({
						saved: state.toText(file.savedDoc ?? ''),
						dirty: true
					}))
				: savedDocumentField,
			revealLineField,
			definitionHover,
			callbackListener,
			editorTheme(documentPrefersDark()),
			keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap])
		]
	});
};

export const highlightTermSpec = (term: string | null): TransactionSpec => ({
	effects: queryHighlightCompartment.reconfigure(queryHighlight(term))
});

export const readOnlySpec = (readOnly: boolean): TransactionSpec => ({
	effects: readOnlyCompartment.reconfigure(readOnlyExtension(readOnly))
});

export const markSavedSpec = (): TransactionSpec => ({ effects: markSavedEffect.of(null) });

export const replaceDocumentSpec = (
	state: EditorState,
	text: string,
	options: { markSaved: boolean }
): TransactionSpec => ({
	changes: { from: 0, to: state.doc.length, insert: text },
	annotations: externalUpdate.of(true),
	effects: options.markSaved ? markSavedEffect.of(null) : []
});

export const externalChangesSpec = (changes: ChangeSet): TransactionSpec => ({
	changes,
	annotations: [externalUpdate.of(true), Transaction.addToHistory.of(false)]
});

export const rebindSpec = (options: {
	key: string;
	filePath: string;
	callbacks: () => CodeEditorCallbacks;
}): TransactionSpec => ({
	effects: [
		bindingCompartment.reconfigure(
			editorBindingFacet.of({ key: options.key, callbacks: options.callbacks })
		),
		languageCompartment.reconfigure(languageForPath(options.filePath))
	]
});

export const selectedText = (state: EditorState): string =>
	state.sliceDoc(state.selection.main.from, state.selection.main.to);

export const cursorLocation = (state: EditorState): EditorLocation =>
	locationAt(state, state.selection.main.head);

const clampedOffset = (state: EditorState, location: EditorReveal): number => {
	const lineNumber = Math.min(Math.max(1, location.line), state.doc.lines);
	const line = state.doc.line(lineNumber);
	return Math.min(line.from + Math.max(0, (location.column ?? 1) - 1), line.to);
};

export const createCodeEditor = (options: {
	parent: HTMLElement;
	state: EditorState;
}): CodeEditorHandle => {
	const view = new EditorView({ parent: options.parent, state: options.state });
	let revealTimer: ReturnType<typeof setTimeout> | null = null;

	const clearRevealTimer = () => {
		if (revealTimer !== null) {
			clearTimeout(revealTimer);
			revealTimer = null;
		}
	};

	return {
		view,
		swapState: (next) => {
			const previous: EditorSnapshot = { state: view.state, scroll: view.scrollSnapshot() };
			clearRevealTimer();
			view.setState(next.state);
			if (next.scroll) {
				view.dispatch({ effects: next.scroll });
			}
			return previous;
		},
		reveal: (location) => {
			const offset = clampedOffset(view.state, location);
			const lineStart = view.state.doc.lineAt(offset).from;
			clearRevealTimer();
			view.dispatch({
				selection: EditorSelection.cursor(offset),
				effects: [
					EditorView.scrollIntoView(offset, { y: 'center' }),
					revealLineEffect.of(lineStart)
				]
			});
			revealTimer = setTimeout(() => {
				revealTimer = null;
				view.dispatch({ effects: revealLineEffect.of(null) });
			}, revealHighlightMilliseconds);
		},
		focus: () => view.focus(),
		destroy: () => {
			clearRevealTimer();
			view.destroy();
		}
	};
};
