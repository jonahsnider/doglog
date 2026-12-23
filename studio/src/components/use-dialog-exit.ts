import { usePresence } from 'motion/react';
import { useEffect, useRef } from 'react';

// Keep the native modal in the top layer until its backdrop and surface have faded together.
export function useDialogExit() {
	const ref = useRef<HTMLDialogElement>(null);
	const [present, remove] = usePresence();
	useEffect(() => {
		if (present) {
			return undefined;
		}
		const dialog = ref.current;
		if (dialog?.open !== true) {
			remove?.();
			return undefined;
		}
		dialog.inert = true;
		dialog.dataset['closing'] = '';
		const fade = dialog
			.getAnimations()
			.find((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'opacity');
		let active = true;
		const finish = () => {
			if (active) {
				remove?.();
			}
		};
		void Promise.resolve(fade?.finished).then(finish, finish);
		return () => {
			active = false;
			delete dialog.dataset['closing'];
			dialog.inert = false;
		};
	}, [present, remove]);
	return ref;
}
