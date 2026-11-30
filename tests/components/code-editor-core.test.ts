import { afterEach, describe, expect, it, vi } from 'vitest';
import { undo } from '@codemirror/commands';
import { Vim, getCM, type CodeMirrorV } from '@replit/codemirror-vim';
import {
	createCodeEditor,
	createEditorState,
	cursorLocation,
	markSavedSpec,
	type CodeEditorHandle
} from '$lib/components/code-editor/code-editor-core';
import type { CodeEditorCallbacks } from '$lib/components/code-editor/code-editor-binding';

type Modifiers = { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean };

const openEditors: { handle: CodeEditorHandle; host: HTMLDivElement }[] = [];

afterEach(() => {
	for (const editor of openEditors.splice(0)) {
		editor.handle.destroy();
		editor.host.remove();
	}
});

const openEditor = (options: {
	key?: string;
	doc: string;
	filePath?: string;
	readOnly?: boolean;
	callbacks?: CodeEditorCallbacks;
	highlightTerm?: string | null;
}): CodeEditorHandle => {
	const host = document.createElement('div');
	const callbacks = options.callbacks ?? {};
	const key = options.key ?? 'answer.ts';
	host.style.height = '300px';
	document.body.append(host);
	const handle = createCodeEditor({
		parent: host,
		state: createEditorState({
			file: {
				key,
				filePath: options.filePath ?? key,
				doc: options.doc,
				readOnly: options.readOnly ?? false
			},
			callbacks: () => callbacks,
			highlightTerm: options.highlightTerm ?? null
		})
	});
	openEditors.push({ handle, host });
	handle.focus();
	return handle;
};

const press = (
	handle: CodeEditorHandle,
	key: string,
	code: string,
	modifiers: Modifiers = {}
): boolean =>
	handle.view.contentDOM.dispatchEvent(
		new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, ...modifiers })
	);

const typeKeys = (handle: CodeEditorHandle, keys: string) => {
	for (const character of keys) {
		press(handle, character, `Key${character.toUpperCase()}`);
	}
};

const vimAdapter = (handle: CodeEditorHandle): CodeMirrorV => {
	const adapter = getCM(handle.view);
	if (!adapter) {
		throw new Error('the vim adapter was not attached to the editor view');
	}
	return adapter as CodeMirrorV;
};

const nextMicrotask = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe('keyboard handling', () => {
	it('keeps focus in the editor and indents when Tab is pressed in insert mode', () => {
		const handle = openEditor({ doc: 'const answer = 42;' });

		press(handle, 'i', 'KeyI');
		const tabWasNotCancelled = press(handle, 'Tab', 'Tab');

		expect(tabWasNotCancelled).toBe(false);
		expect(handle.view.state.doc.toString()).toBe('  const answer = 42;');
		expect(handle.view.hasFocus).toBe(true);
	});

	it('opens the search panel on Ctrl+F instead of paging down', () => {
		const handle = openEditor({ doc: 'alpha\nbeta\ngamma' });

		press(handle, 'f', 'KeyF', { ctrlKey: true });

		expect(handle.view.dom.querySelector('.cm-search')).not.toBeNull();
	});

	it('routes Ctrl+S to the save callback', () => {
		const save = vi.fn(async () => true);
		const handle = openEditor({ key: 'saved.ts', doc: 'x', callbacks: { save } });

		press(handle, 's', 'KeyS', { ctrlKey: true });

		expect(save).toHaveBeenCalledWith('saved.ts');
	});

	it('routes Ctrl+Alt+Left and Right to navigation', () => {
		const navigate = vi.fn();
		const handle = openEditor({ doc: 'x', callbacks: { navigate } });

		press(handle, 'ArrowLeft', 'ArrowLeft', { ctrlKey: true, altKey: true });
		press(handle, 'ArrowRight', 'ArrowRight', { ctrlKey: true, altKey: true });

		expect(navigate.mock.calls).toEqual([['back'], ['forward']]);
	});
});

describe('vim integration', () => {
	it('sends :w to the editor it was typed in when two editors are open', () => {
		const firstSave = vi.fn(async () => true);
		const secondSave = vi.fn(async () => true);
		const first = openEditor({ key: 'first.ts', doc: 'one', callbacks: { save: firstSave } });
		openEditor({ key: 'second.ts', doc: 'two', callbacks: { save: secondSave } });

		Vim.handleEx(vimAdapter(first), 'w');

		expect(firstSave).toHaveBeenCalledWith('first.ts');
		expect(secondSave).not.toHaveBeenCalled();
	});

	it('passes the bang of :q! through as a forced close', () => {
		const requestClose = vi.fn();
		const handle = openEditor({ key: 'closing.ts', doc: 'x', callbacks: { requestClose } });

		Vim.handleEx(vimAdapter(handle), 'q!');

		expect(requestClose).toHaveBeenCalledWith('closing.ts', { force: true });
	});

	it('leaves Ctrl+V to the browser so it pastes instead of starting visual block', () => {
		const handle = openEditor({ doc: 'paste here' });

		const notCancelled = press(handle, 'v', 'KeyV', { ctrlKey: true });

		expect(notCancelled).toBe(true);
		expect(vimAdapter(handle).state.vim.visualMode).toBe(false);
	});

	it('still starts visual block on Ctrl+Q', () => {
		const handle = openEditor({ doc: 'block\nselect' });

		press(handle, 'q', 'KeyQ', { ctrlKey: true });

		expect(vimAdapter(handle).state.vim.visualMode).toBe(true);
		expect(vimAdapter(handle).state.vim.visualBlock).toBe(true);
	});

	it('leaves Ctrl+C and Ctrl+X to the browser when nothing is selected', () => {
		const handle = openEditor({ doc: '41' });

		const copyNotCancelled = press(handle, 'c', 'KeyC', { ctrlKey: true });
		const cutNotCancelled = press(handle, 'x', 'KeyX', { ctrlKey: true });

		expect(copyNotCancelled).toBe(true);
		expect(cutNotCancelled).toBe(true);
		expect(handle.view.state.doc.toString()).toBe('41');
	});

	it('replaces a visual selection on paste and returns to normal mode', async () => {
		const handle = openEditor({ doc: 'hello world' });
		const clipboard = new DataTransfer();
		clipboard.setData('text/plain', 'HE');

		typeKeys(handle, 'vl');
		handle.view.contentDOM.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true })
		);
		await nextMicrotask();
		await nextMicrotask();

		expect(handle.view.state.doc.toString()).toBe('HEllo world');
		expect(vimAdapter(handle).state.vim.visualMode).toBe(false);
	});
});

describe('window commands', () => {
	it.each([
		['sp src/other.ts', 'split', 'src/other.ts'],
		['split', 'split', null],
		['close', 'close', null],
		['only', 'only', null],
		['wincmd j', 'down', null],
		['wincmd k', 'up', null],
		['wincmd w', 'next', null],
		['vs src/other.ts', 'verticalSplit', 'src/other.ts'],
		['vsplit', 'verticalSplit', null],
		['wincmd h', 'left', null],
		['wincmd l', 'right', null],
		['wincmd K', 'moveToTop', null],
		['wincmd L', 'moveToRight', null]
	])('turns :%s into the %s window command', (input, command, argument) => {
		const windowCommand = vi.fn();
		const handle = openEditor({ doc: 'x', callbacks: { windowCommand } });

		Vim.handleEx(vimAdapter(handle), input);

		expect(windowCommand).toHaveBeenCalledWith(command, argument);
	});
});

describe('documents opened with unsaved edits', () => {
	it('starts dirty and becomes clean when edited back to the saved text', () => {
		const dirtyChanged = vi.fn();
		const host = document.createElement('div');
		document.body.append(host);
		const handle = createCodeEditor({
			parent: host,
			state: createEditorState({
				file: {
					key: 'shared.ts',
					filePath: 'shared.ts',
					doc: 'saved!',
					savedDoc: 'saved',
					readOnly: false
				},
				callbacks: () => ({ dirtyChanged }),
				highlightTerm: null
			})
		});
		openEditors.push({ handle, host });

		handle.view.dispatch({ changes: { from: 5, to: 6 }, userEvent: 'delete' });

		expect(dirtyChanged).toHaveBeenCalledWith('shared.ts', false);
	});
});

describe('read-only documents', () => {
	it('ignores vim edits such as dd and x', () => {
		const handle = openEditor({ doc: 'first\nsecond', readOnly: true });

		typeKeys(handle, 'dd');
		typeKeys(handle, 'x');

		expect(handle.view.state.doc.toString()).toBe('first\nsecond');
	});
});

describe('definition requests', () => {
	it('reports the clicked word and offset on Ctrl+click', () => {
		const definitionRequested = vi.fn();
		const handle = openEditor({
			key: 'lookup.ts',
			doc: 'const answer = 42;',
			callbacks: { definitionRequested }
		});
		const target = handle.view.coordsAtPos(8);
		if (!target) {
			throw new Error('no screen coordinates for offset 8 of the test document');
		}

		handle.view.contentDOM.dispatchEvent(
			new MouseEvent('mousedown', {
				clientX: target.left + 1,
				clientY: (target.top + target.bottom) / 2,
				ctrlKey: true,
				button: 0,
				bubbles: true,
				cancelable: true
			})
		);

		expect(definitionRequested).toHaveBeenCalledTimes(1);
		expect(definitionRequested.mock.calls[0][0]).toBe('lookup.ts');
		expect(definitionRequested.mock.calls[0][1]).toMatchObject({
			word: 'answer',
			line: 1,
			offset: 8,
			text: 'const answer = 42;'
		});
	});
});

describe('documents and states', () => {
	it('keeps undo history when a tab is swapped out and back in', () => {
		const handle = openEditor({ key: 'first.ts', doc: 'original' });
		const second = createEditorState({
			file: { key: 'second.ts', filePath: 'second.ts', doc: 'other', readOnly: false },
			callbacks: () => ({}),
			highlightTerm: null
		});

		handle.view.dispatch({ changes: { from: 0, insert: 'edited ' }, userEvent: 'input' });
		const firstSnapshot = handle.swapState({ state: second, scroll: null });
		handle.swapState(firstSnapshot);
		undo(handle.view);

		expect(handle.view.state.doc.toString()).toBe('original');
	});

	it('reports dirty changes and clears them when marked saved', () => {
		const dirtyChanged = vi.fn();
		const handle = openEditor({ key: 'dirty.ts', doc: 'clean', callbacks: { dirtyChanged } });

		handle.view.dispatch({ changes: { from: 5, insert: '!' }, userEvent: 'input' });
		handle.view.dispatch(markSavedSpec());

		expect(dirtyChanged.mock.calls).toEqual([
			['dirty.ts', true],
			['dirty.ts', false]
		]);
	});

	it('moves the cursor to a revealed line and column', () => {
		const handle = openEditor({ doc: 'one\ntwo\nthree\nfour' });

		handle.reveal({ line: 3, column: 2 });

		expect(cursorLocation(handle.view.state)).toMatchObject({ line: 3, column: 2 });
		expect(handle.view.dom.querySelector('.cm-reveal-line')).not.toBeNull();
	});

	it('marks every occurrence of the highlight term', () => {
		const handle = openEditor({ doc: 'needle hay needle', highlightTerm: 'needle' });

		expect(handle.view.dom.querySelectorAll('.cm-query-match')).toHaveLength(2);
	});
});
