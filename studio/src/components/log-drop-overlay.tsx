import { Icon } from '@astryxdesign/core/Icon';
import {
	colorVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useNavigate } from '@tanstack/react-router';
import FileUpIcon from 'lucide-react/icons/file-up';
import { useRef, useState } from 'react';
import { useEventListener } from 'usehooks-ts';
import { draggedFileType, handleLogFileDrop, isLogFile } from '@/data/open-log';
import { toastManager } from '@/components/toast';
import { parserExtensions } from '@/extensions/log-parsers';
import { useDraggedFile } from '@/desktop/file-drop';
import { createCloudDraft } from '@/three/cloud-robots';
import { isRobotConfig } from '@/three/robot-projects';

const styles = stylex.create({
	overlay: {
		pointerEvents: 'none',
		position: 'fixed',
		inset: spacingVars['--spacing-2'],
		zIndex: 50,
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'center',
		gap: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-container'],
		borderWidth: 2,
		borderStyle: 'dashed',
		borderColor: colorVars['--color-accent'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 8%, transparent)`,
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		fontWeight: fontWeightVars['--font-weight-medium'],
		backdropFilter: 'blur(4px)',
	},
});

/** Whether a path dragged over the desktop app may be a log, or a folder of them, which have no extension */
function isLogDrop(path: string): boolean {
	return isLogFile(path) || !path.split(/[/\\]/u).at(-1)!.includes('.');
}

/**
 * Offer to set up a Cloud robot from a dropped model, in browsers that can't add robot projects, see the
 * cloud-robot-projects spec's make a Cloud robot from a model
 */
function offerCloudRobot(file: File, open: (robot: string) => void): void {
	const setUp = async () => {
		try {
			open((await createCloudDraft(file.name, await file.arrayBuffer())).name);
		} catch (error) {
			toastManager.add({
				type: 'error',
				title: "Couldn't open the model",
				description: error instanceof Error ? error.message : String(error),
			});
		}
	};
	toastManager.add({
		title: 'Set up a Cloud robot?',
		description: `Set up a robot for your team from ${file.name}`,
		actionProps: { children: 'Set up', onClick: () => void setUp() },
		timeout: 0,
	});
}

/** Covers the window while a potential log file, or folder of them, is dragged over it */
export function LogDropOverlay() {
	const navigate = useNavigate();
	const [dragging, setDragging] = useState(false);
	// The desktop app gets file drags from Tauri instead of the browser's drag events
	const draggedFile = useDraggedFile();

	// Entering a child element fires before leaving its parent, so count how deep the drag is
	const depth = useRef(0);

	useEventListener('dragenter', (event) => {
		if (event.dataTransfer?.types.includes('Files') === true) {
			depth.current++;
		}
	});
	useEventListener('dragover', (event) => {
		const transfer = event.dataTransfer;
		const type = draggedFileType(transfer);
		if (!transfer || type === undefined) {
			return;
		}
		// Unknown files may be logs, but don't show a log hint over a widget accepting the drag.
		const log =
			!event.defaultPrevented &&
			(type === '' ||
				type === 'application/x-wpilog' ||
				type === 'application/x-wpilogxz' ||
				type === 'application/zstd' ||
				type === 'application/x-revlog' ||
				type === 'application/x-hoot');
		if (!event.defaultPrevented) {
			event.preventDefault();
			// The browser only gives us a MIME type until drop. A parser can claim any suffix.
			transfer.dropEffect = log || parserExtensions().length > 0 ? 'copy' : 'none';
		}
		setDragging(log);
	});
	useEventListener('dragleave', (event) => {
		if (event.dataTransfer?.types.includes('Files') === true) {
			depth.current = Math.max(0, depth.current - 1);
			if (depth.current === 0) {
				setDragging(false);
			}
		}
	});
	useEventListener('drop', (event) => {
		depth.current = 0;
		setDragging(false);
		handleLogFileDrop(event, (file) =>
			offerCloudRobot(file, (robot) => void navigate({ to: '/robot-editor', search: { robot, cloud: true } })),
		);
	});

	const project = draggedFile !== undefined && isRobotConfig(draggedFile);
	if (!dragging && !project && !(draggedFile !== undefined && isLogDrop(draggedFile))) {
		return null;
	}

	return (
		<div {...stylex.props(styles.overlay)}>
			<Icon icon={FileUpIcon} size="lg" color="accent" />
			{project ? 'Drop to add robot project' : 'Drop to open log'}
		</div>
	);
}
