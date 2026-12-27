import { Button } from '@astryxdesign/core/Button';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { m, useIsPresent } from 'motion/react';
import { closeLog, useLogProgress } from '@/data/source';
import { ThemedProgressBar } from '@/timeline/themed-progress-bar';
import { duration, easing, useMotionTransition } from '@/lib/motion';

const styles = stylex.create({
	content: {
		gridArea: '1 / 1',
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-3'],
		width: '100%',
		paddingInline: spacingVars['--spacing-4'],
	},
});

export function LogProgress({ id, fileName, cancelable }: { id: string; fileName: string; cancelable?: boolean }) {
	const present = useIsPresent();
	// Avoid flashing progress for small logs.
	const enter = useMotionTransition({ duration: duration.medium, ease: easing.entrance });
	const exit = useMotionTransition({ duration: duration.mediumMin, ease: easing.exit });
	const progress = useLogProgress();
	return (
		<m.div
			data-log-progress
			initial={{ opacity: 0 }}
			animate={{ opacity: 1, transition: { ...enter, delay: duration.fastMax } }}
			exit={{ opacity: 0, transition: exit }}
			inert={!present}
			{...stylex.props(styles.content)}
		>
			<ThemedProgressBar label={`Loading ${fileName}`} value={progress} />
			{cancelable === true && <Button label="Cancel" variant="ghost" size="sm" onClick={() => closeLog(id)} />}
		</m.div>
	);
}
