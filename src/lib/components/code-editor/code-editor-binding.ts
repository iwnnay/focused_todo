import { Annotation, Compartment, Facet, type ChangeSet } from '@codemirror/state';

export type EditorLocation = { line: number; column: number; offset: number };

export type EditorWordRequest = EditorLocation & { word: string | null; text: string };

export type HoverContent = {
	signature: string;
	documentation: string;
	valuePreview: string | null;
};

export type WindowCommand =
	| 'split'
	| 'verticalSplit'
	| 'close'
	| 'only'
	| 'down'
	| 'up'
	| 'left'
	| 'right'
	| 'next'
	| 'previous'
	| 'moveToTop'
	| 'moveToBottom'
	| 'moveToLeft'
	| 'moveToRight';

export const windowCommandKeys: Readonly<Record<string, WindowCommand>> = {
	j: 'down',
	k: 'up',
	h: 'left',
	l: 'right',
	w: 'next',
	W: 'previous',
	p: 'previous',
	s: 'split',
	v: 'verticalSplit',
	c: 'close',
	o: 'only',
	J: 'moveToBottom',
	K: 'moveToTop',
	H: 'moveToLeft',
	L: 'moveToRight'
};

export type CodeEditorCallbacks = {
	save?: (key: string) => Promise<boolean>;
	requestClose?: (key: string, options: { force: boolean }) => void;
	dirtyChanged?: (key: string, dirty: boolean) => void;
	cursorMoved?: (key: string, location: EditorLocation) => void;
	documentChanged?: (key: string, changes: ChangeSet) => void;
	definitionRequested?: (key: string, request: EditorWordRequest) => void;
	hoverRequested?: (key: string, request: EditorWordRequest) => Promise<HoverContent | null>;
	navigate?: (direction: 'back' | 'forward') => void;
	cycleTab?: (direction: 'next' | 'previous') => void;
	windowCommand?: (command: WindowCommand, argument: string | null) => void;
};

export type EditorBinding = { key: string; callbacks: () => CodeEditorCallbacks };

export type EditorDocument = {
	key: string;
	filePath: string;
	doc: string;
	readOnly: boolean;
	savedDoc?: string;
};

export type EditorReveal = { line: number; column?: number };

export type KeyedEditorReveal = EditorReveal & { key: string; nonce: number };

export type CodeEditorController = {
	activeKey: () => string | null;
	textOf: (key: string) => string | null;
	isDirty: (key: string) => boolean;
	cursorOf: (key: string) => EditorLocation | null;
	selectedText: (key: string) => string;
	markSaved: (key: string) => void;
	replaceDocument: (key: string, text: string, options: { markSaved: boolean }) => void;
	applyExternalChanges: (key: string, changes: ChangeSet) => void;
	forget: (key: string) => void;
	renameKey: (oldKey: string, newKey: string, newPath: string) => void;
	focus: () => void;
};

export const editorBindingFacet = Facet.define<EditorBinding, EditorBinding | null>({
	combine: (values) => values[0] ?? null
});

export const bindingCompartment = new Compartment();

export const externalUpdate = Annotation.define<boolean>();
