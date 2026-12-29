import DatabaseIcon from 'lucide-react/icons/database';
import FileIcon from 'lucide-react/icons/file';
import MonitorPlayIcon from 'lucide-react/icons/monitor-play';
import RadioTowerIcon from 'lucide-react/icons/radio-tower';
import { Spinner } from '@astryxdesign/core/Spinner';
import { AnimatePresence, domAnimation, LazyMotion, m } from 'motion/react';
import type { LiveSource, Source } from '@/data/source';
import { duration, useMotionTransition } from '@/lib/motion';
import { sessionName } from '@/simulator/session';
import { liveColors } from '@/sidebar/source-labels';

function SimulatorIcon({ status }: { status: LiveSource['status'] }) {
	const connecting = status === 'connecting';
	const transition = useMotionTransition({ duration: duration.fast, ease: 'easeInOut' });
	return (
		<LazyMotion features={domAnimation}>
			<span data-simulator-icon="" aria-hidden>
				<m.span initial={{ opacity: 1 }} animate={{ opacity: connecting ? 0 : 1 }} transition={transition}>
					<MonitorPlayIcon color={liveColors[status]} size={16} />
				</m.span>
				<AnimatePresence>
					{connecting && (
						<m.span
							data-simulator-spinner=""
							initial={{ opacity: 0 }}
							animate={{ opacity: 1 }}
							transition={transition}
							exit={{ opacity: 0 }}
						>
							<Spinner size="sm" aria-hidden />
						</m.span>
					)}
				</AnimatePresence>
			</span>
		</LazyMotion>
	);
}

/** A file for logs, and the connection's state for the live session */
export function SourceIcon({ source }: { source: Source | undefined }) {
	if (source?.type === 'live' && sessionName(source.host) !== undefined) {
		return <SimulatorIcon status={source.status} />;
	}
	if (source?.status === 'loading' || source?.status === 'connecting') {
		return <Spinner />;
	}

	if (source === undefined) {
		return <DatabaseIcon />;
	}
	if (source.type === 'log') {
		return <FileIcon />;
	}
	return <RadioTowerIcon color={liveColors[source.status]} />;
}
