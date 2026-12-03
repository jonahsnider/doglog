import * as stylex from '@stylexjs/stylex';
import { AnimatePresence, domAnimation, LazyMotion, m } from 'motion/react';
import type { ReactNode } from 'react';
import { duration, easing, useMotionTransition } from '@/lib/motion';

const styles = stylex.create({
	body: {
		display: 'flex',
		flexDirection: 'column',
		minHeight: 0,
		overflow: 'hidden',
	},
});

/** A collapsible section's contents, which slide open and closed under its header */
export function SectionBody({ open, children }: { open: boolean; children: ReactNode }) {
	const resize = useMotionTransition({ duration: duration.mediumMin, ease: easing.move });
	return (
		<LazyMotion features={domAnimation} strict>
			<AnimatePresence initial={false}>
				{open && (
					<m.div
						{...stylex.props(styles.body)}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the sections below
						initial={{ height: 0 }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the sections below
						animate={{ height: 'auto', transition: resize }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the sections below
						exit={{ height: 0, transition: resize }}
					>
						{children}
					</m.div>
				)}
			</AnimatePresence>
		</LazyMotion>
	);
}
