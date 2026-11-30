import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import CodeEditor from '$lib/components/code-editor/CodeEditor.svelte';
import type {
	CodeEditorController,
	EditorDocument
} from '$lib/components/code-editor/code-editor-binding';

const fileA: EditorDocument = { key: 'a.ts', filePath: 'a.ts', doc: 'alpha', readOnly: false };
const fileB: EditorDocument = { key: 'b.ts', filePath: 'b.ts', doc: 'beta', readOnly: false };

const editorContent = (): HTMLElement => {
	const content = document.querySelector<HTMLElement>('.cm-content');
	if (!content) {
		throw new Error('the code editor content element was not rendered');
	}
	return content;
};

const press = (key: string, code: string) =>
	editorContent().dispatchEvent(
		new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true })
	);

describe('CodeEditor tabs', () => {
	it('keeps unsaved edits of a tab when switching away and back', async () => {
		let controller: CodeEditorController | null = null;
		const dirtyChanged = vi.fn();
		const page = render(CodeEditor, {
			file: fileA,
			callbacks: { dirtyChanged },
			onReady: (ready: CodeEditorController) => (controller = ready)
		});
		await vi.waitFor(() => expect(document.querySelector('.cm-content')).not.toBeNull());

		press('i', 'KeyI');
		press('Tab', 'Tab');
		await page.rerender({ file: fileB });
		await page.rerender({ file: fileA });

		expect(controller).not.toBeNull();
		expect(controller!.activeKey()).toBe('a.ts');
		expect(controller!.textOf('a.ts')).toBe('  alpha');
		expect(controller!.isDirty('a.ts')).toBe(true);
		expect(controller!.textOf('b.ts')).toBe('beta');
		expect(dirtyChanged).toHaveBeenCalledWith('a.ts', true);
	});

	it('marks a background tab saved and reports the dirty change for it', async () => {
		let controller: CodeEditorController | null = null;
		const dirtyChanged = vi.fn();
		const page = render(CodeEditor, {
			file: fileA,
			callbacks: { dirtyChanged },
			onReady: (ready: CodeEditorController) => (controller = ready)
		});
		await vi.waitFor(() => expect(document.querySelector('.cm-content')).not.toBeNull());

		press('i', 'KeyI');
		press('Tab', 'Tab');
		await page.rerender({ file: fileB });
		controller!.markSaved('a.ts');

		expect(controller!.isDirty('a.ts')).toBe(false);
		expect(dirtyChanged).toHaveBeenLastCalledWith('a.ts', false);
	});
});
