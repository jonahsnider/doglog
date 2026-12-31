import type { Hotkey } from '@tanstack/react-hotkeys';
import { nanoid } from 'nanoid';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { ToastCard } from '@/components/toasts';

export type ToastType = 'info' | 'success' | 'warning' | 'error' | 'loading';

export interface ToastOptions {
	type?: ToastType;
	title: ReactNode;
	description?: ReactNode;
	action?: ReactNode;
	/** A button at the end of the toast, with its shortcut in a tooltip */
	actionProps?: { children: string; onClick: () => void; shortcut?: Hotkey };
	/** How much is done out of `max`, shown as a progress bar under the description */
	progress?: { value: number; max: number };
	/** Milliseconds before it hides on its own, 0 keeps it until it's dismissed. Errors and loading toasts always stay. */
	timeout?: number;
}

let pendingToasts: Map<string, ToastOptions> | undefined = new Map();

/**
 * Shows toasts from anywhere, including outside React and before `Toasts` renders. `update` replaces a toast's contents
 * in place, or shows it with that ID if it's gone.
 */
export const toastManager = {
	add(options: ToastOptions): string {
		const id = nanoid();
		toastManager.update(id, options);
		return id;
	},
	update(id: string, options: ToastOptions): void {
		if (pendingToasts) {
			pendingToasts.set(id, options);
			return;
		}
		const { type = 'info', timeout, ...contents } = options;
		toast.custom(() => <ToastCard id={id} type={type} {...contents} />, {
			id,
			// Undefined uses the toaster's default, and resets the duration of a toast this replaces
			duration: type === 'error' || type === 'loading' || timeout === 0 ? Infinity : timeout,
		});
	},
	close(id: string): void {
		if (pendingToasts) {
			pendingToasts.delete(id);
		} else {
			toast.dismiss(id);
		}
	},
	/** Whether a toast is still open. Its timeout pauses while Studio is hidden or the user hovers over it. */
	isOpen(id: string): boolean {
		return pendingToasts?.has(id) ?? toast.getToasts().some((shown) => shown.id === id);
	},
};

export function flushPendingToasts(): void {
	const pending = pendingToasts;
	pendingToasts = undefined;
	pending?.forEach((options, id) => toastManager.update(id, options));
}
