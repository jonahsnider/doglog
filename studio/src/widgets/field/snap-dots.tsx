import { AnimatePresence, m } from 'motion/react';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { visibleTargets, type Target } from './measurements';

export function SnapDots({ targets }: { targets: Target[] }) {
	const enter = useMotionTransition({ duration: duration.fast, ease: easing.entrance });
	const exit = useMotionTransition({ duration: duration.exit, ease: easing.exit });
	return (
		<AnimatePresence>
			{targets.length > 0 && (
				<m.g
					initial={{ opacity: 0 }}
					animate={{ opacity: 1, transition: enter }}
					exit={{ opacity: 0, transition: exit }}
				>
					{visibleTargets(targets).map(({ screen, point }) => (
						<circle
							key={point.binding ?? point.name}
							cx={screen.x}
							cy={screen.y}
							r={3}
							stroke="black"
							strokeOpacity={0.8}
							fill="white"
							strokeWidth={1.25}
						/>
					))}
				</m.g>
			)}
		</AnimatePresence>
	);
}
