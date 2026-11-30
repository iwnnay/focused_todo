import { SvelteSet } from 'svelte/reactivity';
import { request } from '$lib/api';
import type { HoverContent } from '$lib/components/code-editor/code-editor-binding';
import type { LanguageAnswer, LanguageRequestKind } from '$lib/server/language-service';

export type NavigationReply = Extract<LanguageAnswer, { kind: 'navigate' }>;

type PendingRequest = { identity: string; content: string; answer: Promise<LanguageAnswer> };

const slowAfterMilliseconds = 600;

const extensionOf = (path: string): string => {
	const name = path.slice(path.lastIndexOf('/') + 1);
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(dot).toLowerCase() : '';
};

const isAbort = (caught: unknown): boolean =>
	caught instanceof DOMException && caught.name === 'AbortError';

export class LanguageClient {
	busyLabel = $state('');
	private answeredOnce = false;
	private slowCount = 0;
	private unsupportedExtensions = new SvelteSet<string>();
	private pending: PendingRequest[] = [];
	private hoverAbort: AbortController | null = null;

	constructor(readonly projectId: string) {}

	isUnsupported(path: string): boolean {
		return this.unsupportedExtensions.has(extensionOf(path));
	}

	navigate(path: string, content: string, offset: number): Promise<LanguageAnswer> {
		return this.send(path, content, offset, 'navigate', undefined);
	}

	async hover(path: string, content: string, offset: number): Promise<HoverContent | null> {
		const abort = new AbortController();
		let answer: LanguageAnswer;
		this.hoverAbort?.abort();
		this.hoverAbort = abort;
		if (this.isUnsupported(path)) {
			return null;
		}
		try {
			answer = await this.send(path, content, offset, 'hover', abort.signal);
		} catch (caught) {
			if (!isAbort(caught)) {
				console.warn(`hover lookup for ${path} at offset ${offset} failed`, caught);
			}
			return null;
		} finally {
			if (this.hoverAbort === abort) {
				this.hoverAbort = null;
			}
		}
		return answer.supported && answer.kind === 'hover' ? answer.hover : null;
	}

	private send(
		path: string,
		content: string,
		offset: number,
		kind: LanguageRequestKind,
		signal: AbortSignal | undefined
	): Promise<LanguageAnswer> {
		const identity = `${kind}|${path}|${offset}`;
		const existing = signal
			? undefined
			: this.pending.find((entry) => entry.identity === identity && entry.content === content);
		let markedSlow = false;
		let slowTimer: ReturnType<typeof setTimeout> | null = null;
		if (existing) {
			return existing.answer;
		}
		slowTimer = setTimeout(() => {
			markedSlow = true;
			this.markSlow(1);
		}, slowAfterMilliseconds);
		const answer: Promise<LanguageAnswer> = request<LanguageAnswer>('/api/ide/language', {
			method: 'POST',
			body: JSON.stringify({ projectId: this.projectId, path, content, offset, kind }),
			signal
		})
			.then((reply) => {
				if (!reply.supported) {
					this.unsupportedExtensions.add(extensionOf(path));
				}
				this.answeredOnce = true;
				return reply;
			})
			.finally(() => {
				if (slowTimer !== null) {
					clearTimeout(slowTimer);
				}
				if (markedSlow) {
					this.markSlow(-1);
				}
				this.pending = this.pending.filter((entry) => entry.answer !== answer);
			});
		this.pending.push({ identity, content, answer });
		return answer;
	}

	private markSlow(change: number): void {
		this.slowCount = Math.max(0, this.slowCount + change);
		this.busyLabel =
			this.slowCount > 0
				? this.answeredOnce
					? 'TypeScript working…'
					: 'TypeScript warming up…'
				: '';
	}
}
