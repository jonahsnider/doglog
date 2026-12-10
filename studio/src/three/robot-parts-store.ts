// The parts of each added robot, saved so widgets list the parts' entries as soon as a dashboard opens, before the
// robot's project folder is read. Updated from the projects' configs, see `refreshRobotConfigs()`.
import { useSelector } from '@tanstack/react-store';
import { createPersistedAtom } from '@/lib/persisted-store';
import { type RobotParts, robotPartsSchema, setRobotPartsSource } from '@doglog/dashboards/three/robot-parts';

export const robotPartsStore = createPersistedAtom('robot-parts', robotPartsSchema.catch({}), {});

/** Lists the saved robots' parts in widgets, see `deviceRobotParts()`. Call it once when the app starts. */
export function syncRobotParts(): void {
	setRobotPartsSource(() => robotPartsStore.get());
}

/** The parts of every robot, for components to list a widget's parts again when they change */
export const useRobotParts = (): RobotParts => useSelector(robotPartsStore);
