import {
	Compartment,
	EditorState,
	Prec,
	StateEffect,
	StateField,
	type Extension,
	type Text
} from '@codemirror/state';
import {
	Decoration,
	EditorView,
	MatchDecorator,
	ViewPlugin,
	hoverTooltip,
	type DecorationSet,
	type ViewUpdate
} from '@codemirror/view';
import { openSearchPanel } from '@codemirror/search';
import { Vim, getCM, type CodeMirrorV } from '@replit/codemirror-vim';
import {
	editorBindingFacet,
	externalUpdate,
	type EditorLocation,
	type EditorWordRequest,
	type HoverContent
} from './code-editor-binding';

type SavedDocument = { saved: Text; dirty: boolean };

const queryMatchMark = Decoration.mark({ class: 'cm-query-match' });
const revealLineMark = Decoration.line({ class: 'cm-reveal-line' });
const hoverDelayMilliseconds = 400;

export const markSavedEffect = StateEffect.define<null>();

export const revealLineEffect = StateEffect.define<number | null>();

export const readOnlyCompartment = new Compartment();

export const queryHighlightCompartment = new Compartment();

export const savedDocumentField = StateField.define<SavedDocument>({
	create: (state) => ({ saved: state.doc, dirty: false }),
	update: (value, transaction) => {
		if (transaction.effects.some((effect) => effect.is(markSavedEffect))) {
			return { saved: transaction.newDoc, dirty: false };
		}
		if (!transaction.docChanged) {
			return value;
		}
		return { saved: value.saved, dirty: !transaction.newDoc.eq(value.saved) };
	}
});

export const revealLineField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update: (decorations, transaction) => {
		let next = decorations.map(transaction.changes);
		for (const effect of transaction.effects) {
			if (effect.is(revealLineEffect)) {
				next =
					effect.value === null
						? Decoration.none
						: Decoration.set([revealLineMark.range(effect.value)]);
			}
		}
		return next;
	},
	provide: (field) => EditorView.decorations.from(field)
});

export const isStateDirty = (state: EditorState): boolean => state.field(savedDocumentField).dirty;

export const readOnlyExtension = (readOnly: boolean): Extension =>
	readOnly
		? [
				EditorState.readOnly.of(true),
				EditorState.changeFilter.of(
					(transaction) => transaction.annotation(externalUpdate) === true
				)
			]
		: [];

const escapeRegularExpression = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const queryHighlightPlugin = (decorator: MatchDecorator): Extension =>
	ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			constructor(view: EditorView) {
				this.decorations = decorator.createDeco(view);
			}
			update(update: ViewUpdate) {
				this.decorations = decorator.updateDeco(update, this.decorations);
			}
		},
		{ decorations: (plugin) => plugin.decorations }
	);

export const queryHighlight = (term: string | null): Extension =>
	term
		? queryHighlightPlugin(
				new MatchDecorator({
					regexp: new RegExp(escapeRegularExpression(term), 'g'),
					decoration: queryMatchMark
				})
			)
		: [];

export const locationAt = (state: EditorState, offset: number): EditorLocation => {
	const line = state.doc.lineAt(offset);
	return { line: line.number, column: offset - line.from + 1, offset };
};

const wordRequestAt = (state: EditorState, offset: number): EditorWordRequest => {
	const word = state.wordAt(offset);
	return {
		...locationAt(state, offset),
		word: word ? state.sliceDoc(word.from, word.to) : null,
		text: state.doc.toString()
	};
};

const isModifierHeld = (event: KeyboardEvent | MouseEvent): boolean =>
	event.ctrlKey || event.metaKey;

export const editorShortcuts = Prec.highest(
	EditorView.domEventHandlers({
		keydown: (event, view) => {
			const binding = view.state.facet(editorBindingFacet);
			const callbacks = binding?.callbacks() ?? {};
			const plainModifier = isModifierHeld(event) && !event.altKey && !event.shiftKey;
			const key = event.key.toLowerCase();
			const historyArrow = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
			if (plainModifier && key === 'f') {
				openSearchPanel(view);
				return true;
			}
			if (plainModifier && key === 's') {
				if (binding) {
					void callbacks.save?.(binding.key);
				}
				return true;
			}
			if (event.ctrlKey && event.altKey && !event.shiftKey && historyArrow && callbacks.navigate) {
				callbacks.navigate(event.key === 'ArrowLeft' ? 'back' : 'forward');
				return true;
			}
			return false;
		}
	})
);

export const definitionClick = Prec.highest(
	EditorView.domEventHandlers({
		mousedown: (event, view) => {
			const binding = view.state.facet(editorBindingFacet);
			const definitionRequested = binding?.callbacks().definitionRequested;
			const wantsDefinition = event.button === 0 && isModifierHeld(event) && !event.altKey;
			const offset = wantsDefinition
				? view.posAtCoords({ x: event.clientX, y: event.clientY })
				: null;
			if (!binding || !definitionRequested || offset === null) {
				return false;
			}
			definitionRequested(binding.key, wordRequestAt(view.state, offset));
			return true;
		}
	})
);

const hoverContentElement = (content: HoverContent): HTMLElement => {
	const container = document.createElement('div');
	const signature = document.createElement('pre');
	container.className = 'cm-code-hover';
	signature.className = 'cm-code-hover-signature';
	signature.textContent = content.signature;
	container.append(signature);
	if (content.valuePreview) {
		const value = document.createElement('pre');
		value.className = 'cm-code-hover-value';
		value.textContent = `= ${content.valuePreview}`;
		container.append(value);
	}
	if (content.documentation) {
		const documentation = document.createElement('div');
		documentation.className = 'cm-code-hover-documentation';
		documentation.textContent = content.documentation;
		container.append(documentation);
	}
	return container;
};

export const definitionHover = hoverTooltip(
	async (view, offset) => {
		const binding = view.state.facet(editorBindingFacet);
		const hoverRequested = binding?.callbacks().hoverRequested;
		const word = view.state.wordAt(offset);
		let content: HoverContent | null = null;
		if (!binding || !hoverRequested || !word) {
			return null;
		}
		content = await hoverRequested(binding.key, wordRequestAt(view.state, offset));
		if (!content) {
			return null;
		}
		return {
			pos: word.from,
			end: word.to,
			above: true,
			create: () => ({ dom: hoverContentElement(content) })
		};
	},
	{ hoverTime: hoverDelayMilliseconds }
);

const visualModeAdapter = (view: EditorView): CodeMirrorV | null => {
	const adapter = getCM(view) as CodeMirrorV | null;
	return adapter?.state.vim?.visualMode ? adapter : null;
};

const leaveVisualMode = (view: EditorView) => {
	queueMicrotask(() => {
		const adapter = visualModeAdapter(view);
		if (adapter) {
			Vim.handleKey(adapter, '<Esc>', 'user');
		}
	});
};

const pasteOverVisualSelection = (view: EditorView, event: ClipboardEvent) => {
	const adapter = visualModeAdapter(view);
	const text = event.clipboardData?.getData('text/plain') ?? '';
	if (!adapter || !text || view.state.readOnly) {
		return;
	}
	event.preventDefault();
	event.stopPropagation();
	view.dispatch(view.state.replaceSelection(text), {
		userEvent: 'input.paste',
		scrollIntoView: true
	});
	leaveVisualMode(view);
};

const visualPastePlugin = ViewPlugin.define((view) => {
	const listener = (event: ClipboardEvent) => pasteOverVisualSelection(view, event);
	view.dom.addEventListener('paste', listener, true);
	return { destroy: () => view.dom.removeEventListener('paste', listener, true) };
});

export const clipboardBridge: Extension = [
	visualPastePlugin,
	EditorView.domEventObservers({
		cut: (_event, view) => leaveVisualMode(view)
	})
];

export const callbackListener = EditorView.updateListener.of((update) => {
	const binding = update.state.facet(editorBindingFacet);
	const callbacks = binding?.callbacks();
	const wasDirty = isStateDirty(update.startState);
	const dirty = isStateDirty(update.state);
	const userChanged =
		update.docChanged &&
		update.transactions.every(
			(transaction) => !transaction.docChanged || transaction.annotation(externalUpdate) !== true
		);
	if (!binding || !callbacks) {
		return;
	}
	if (wasDirty !== dirty) {
		callbacks.dirtyChanged?.(binding.key, dirty);
	}
	if (userChanged) {
		callbacks.documentChanged?.(binding.key, update.changes);
	}
	if (update.selectionSet || update.docChanged) {
		callbacks.cursorMoved?.(
			binding.key,
			locationAt(update.state, update.state.selection.main.head)
		);
	}
});
