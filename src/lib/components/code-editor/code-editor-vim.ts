import type { EditorView } from '@codemirror/view';
import { Vim, type CodeMirrorV } from '@replit/codemirror-vim';
import {
	editorBindingFacet,
	windowCommandKeys,
	type EditorBinding,
	type WindowCommand
} from './code-editor-binding';

type ExParams = { input?: string; bang?: boolean; argString?: string };

const releasedVimKeys: { keys: string; context?: string }[] = [
	{ keys: '<C-c>' },
	{ keys: '<C-c>', context: 'insert' },
	{ keys: '<C-x>' },
	{ keys: '<C-v>' }
];

let vimIntegrationInstalled = false;

const hasBang = (params?: ExParams): boolean =>
	params?.bang === true || (params?.input ?? '').trim().endsWith('!');

const bindingOf = (adapter: CodeMirrorV): EditorBinding | null =>
	(adapter.cm6 as EditorView).state.facet(editorBindingFacet);

const unmapDefault = Vim.unmap as (keys: string, context?: string) => unknown;

const writeCommand = (adapter: CodeMirrorV) => {
	const binding = bindingOf(adapter);
	if (binding) {
		void binding.callbacks().save?.(binding.key);
	}
};

const quitCommand = (adapter: CodeMirrorV, params?: ExParams) => {
	const binding = bindingOf(adapter);
	if (binding) {
		binding.callbacks().requestClose?.(binding.key, { force: hasBang(params) });
	}
};

const writeQuitCommand = (adapter: CodeMirrorV) => {
	const binding = bindingOf(adapter);
	const save = binding?.callbacks().save;
	if (!binding || !save) {
		return;
	}
	void save(binding.key).then((saved) => {
		if (saved) {
			binding.callbacks().requestClose?.(binding.key, { force: true });
		}
	});
};

const cycleCommand = (direction: 'next' | 'previous') => (adapter: CodeMirrorV) => {
	bindingOf(adapter)?.callbacks().cycleTab?.(direction);
};

const windowCommand =
	(command: WindowCommand, takesArgument: boolean) => (adapter: CodeMirrorV, params?: ExParams) => {
		const argument = takesArgument ? (params?.argString ?? '').trim() : '';
		bindingOf(adapter)
			?.callbacks()
			.windowCommand?.(command, argument || null);
	};

const wincmdCommand = (adapter: CodeMirrorV, params?: ExParams) => {
	const command = windowCommandKeys[(params?.argString ?? '').trim()];
	if (command) {
		bindingOf(adapter)?.callbacks().windowCommand?.(command, null);
	}
};

export const installVimIntegration = () => {
	if (vimIntegrationInstalled) {
		return;
	}
	vimIntegrationInstalled = true;
	Vim.defineEx('write', 'w', writeCommand);
	Vim.defineEx('quit', 'q', quitCommand);
	Vim.defineEx('wq', 'wq', writeQuitCommand);
	Vim.defineEx('bnext', 'bn', cycleCommand('next'));
	Vim.defineEx('bprevious', 'bp', cycleCommand('previous'));
	Vim.defineEx('split', 'sp', windowCommand('split', true));
	Vim.defineEx('vsplit', 'vs', windowCommand('verticalSplit', true));
	Vim.defineEx('close', 'clo', windowCommand('close', false));
	Vim.defineEx('only', 'on', windowCommand('only', false));
	Vim.defineEx('wincmd', 'winc', wincmdCommand);
	for (const released of releasedVimKeys) {
		unmapDefault(released.keys, released.context);
	}
};
