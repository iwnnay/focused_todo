<script lang="ts">
	import { onMount } from 'svelte';

	let {
		orientation,
		value = $bindable(),
		minimum,
		maximum,
		label,
		storageKey = null,
		step = 10,
		largeStep = 40,
		dragging = $bindable(false)
	}: {
		orientation: 'columns' | 'rows';
		value: number;
		minimum: number;
		maximum: number;
		label: string;
		storageKey?: string | null;
		step?: number;
		largeStep?: number;
		dragging?: boolean;
	} = $props();

	let dragOrigin: { pointer: number; value: number } | null = null;

	const clamp = (next: number): number => Math.min(maximum, Math.max(minimum, Math.round(next)));

	const pointerPosition = (event: PointerEvent): number =>
		orientation === 'columns' ? event.clientX : event.clientY;

	const persist = () => {
		if (!storageKey) {
			return;
		}
		try {
			localStorage.setItem(storageKey, String(value));
		} catch {
			return;
		}
	};

	const startDrag = (event: PointerEvent) => {
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		dragOrigin = { pointer: pointerPosition(event), value };
		dragging = true;
	};

	const trackDrag = (event: PointerEvent) => {
		if (dragOrigin) {
			value = clamp(dragOrigin.value + pointerPosition(event) - dragOrigin.pointer);
		}
	};

	const endDrag = (event: PointerEvent) => {
		if (!dragOrigin) {
			return;
		}
		(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
		dragOrigin = null;
		dragging = false;
		persist();
	};

	const resizeWithKeys = (event: KeyboardEvent) => {
		const amount = event.shiftKey ? largeStep : step;
		const shrinkKey = orientation === 'columns' ? 'ArrowLeft' : 'ArrowUp';
		const growKey = orientation === 'columns' ? 'ArrowRight' : 'ArrowDown';
		if (event.key !== shrinkKey && event.key !== growKey) {
			return;
		}
		event.preventDefault();
		value = clamp(value + (event.key === growKey ? amount : -amount));
		persist();
	};

	const readSaved = (): number => {
		try {
			return storageKey ? parseInt(localStorage.getItem(storageKey) ?? '', 10) : Number.NaN;
		} catch {
			return Number.NaN;
		}
	};

	onMount(() => {
		const saved = readSaved();
		if (!Number.isNaN(saved)) {
			value = clamp(saved);
		}
	});
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="split-resizer {orientation}"
	class:dragging
	role="separator"
	aria-orientation={orientation === 'columns' ? 'vertical' : 'horizontal'}
	aria-label={label}
	aria-valuenow={value}
	aria-valuemin={minimum}
	aria-valuemax={maximum}
	tabindex="0"
	onpointerdown={startDrag}
	onpointermove={trackDrag}
	onpointerup={endDrag}
	onpointercancel={endDrag}
	onkeydown={resizeWithKeys}
></div>

<style>
	.split-resizer {
		flex-shrink: 0;
		background: var(--border);
		touch-action: none;
		transition: background 0.1s;
	}

	.split-resizer.columns {
		width: 5px;
		cursor: col-resize;
	}

	.split-resizer.rows {
		height: 5px;
		cursor: row-resize;
	}

	.split-resizer:hover,
	.split-resizer:focus-visible,
	.split-resizer.dragging {
		background: var(--accent-muted);
		outline: none;
	}
</style>
