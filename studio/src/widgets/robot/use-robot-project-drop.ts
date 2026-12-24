import { type DragEvent, useState } from 'react';
import { draggedFileType, isLogFile } from '@/data/open-log';
import { useFileDropTarget } from '@/desktop/file-drop';
import { addDroppedRobotProject, isRobotConfig, type RobotProject } from '@/three/robot-projects';

/** Add dropped project folders one at a time, so they don't overwrite each other's saved projects */
function addDroppedProjects(
	projects: readonly (Omit<RobotProject, 'name'> | FileSystemDirectoryEntry)[],
): Promise<void> {
	return projects.reduce<Promise<void>>(
		(previous, project) => previous.then(() => addDroppedRobotProject(project)),
		Promise.resolve(),
	);
}

/**
 * Lets project folders be dropped on the element given `dropProps`, like the Settings page, adding anything dropped as
 * a project. `dragging` is for `RobotProjectsSetting`, which shows the hint.
 */
export function useRobotProjectDrop() {
	const [webDragging, setWebDragging] = useState(false);
	// Logs dropped here still open, everything else is a folder or a config, whose folder is added
	const desktopDrop = useFileDropTarget(
		(name) => !isLogFile(name),
		(paths) =>
			void addDroppedProjects(
				paths
					.filter((path) => !isLogFile(path))
					.map((path) => ({ path: isRobotConfig(path) ? path.replace(/[/\\][^/\\]*$/u, '') : path })),
			),
	);
	return {
		dragging: webDragging || desktopDrop.over,
		dropProps: {
			ref: desktopDrop.ref,
			onDragOver: (event: DragEvent<HTMLDivElement>) => {
				const type = draggedFileType(event.dataTransfer);
				// Folders have no type, files are only known once they're dropped
				const folder = type === '' || type === 'application/json';
				setWebDragging(folder);
				if (folder) {
					event.preventDefault();
					event.dataTransfer.dropEffect = 'copy';
				}
			},
			onDragLeave: (event: DragEvent<HTMLDivElement>) => {
				if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
					setWebDragging(false);
				}
			},
			onDrop: (event: DragEvent<HTMLDivElement>) => {
				setWebDragging(false);
				// Handles have to be requested before the event ends
				const folders = Array.from(event.dataTransfer.items).flatMap((item) => {
					const entry = item.webkitGetAsEntry();
					if (entry?.isDirectory !== true) {
						return [];
					}
					// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- It's a folder's entry
					const folder = entry as FileSystemDirectoryEntry;
					return [
						item
							.getAsFileSystemHandle?.()
							.then((handle) => (handle instanceof FileSystemDirectoryHandle ? { handle } : folder)) ??
							Promise.resolve(folder),
					];
				});
				if (folders.length > 0) {
					event.preventDefault();
					void Promise.all(folders).then(addDroppedProjects);
				}
			},
		},
	};
}
