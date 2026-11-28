// The parts of each added robot and the entries that move them, saved so widgets list the parts' entries as soon as a
// dashboard opens, before the robot's project folder is read. Updated from the projects' configs, see
// `refreshRobotConfigs()`.
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';

const partEntry = z.object({ name: z.string(), entry: z.string().optional() });

export type PartEntry = z.infer<typeof partEntry>;

const robotParts = z.record(z.string(), z.array(partEntry));

/** Parts by robot name, in their config's order */
export type RobotParts = z.infer<typeof robotParts>;

export const robotPartsStore = createPersistedAtom('robot-parts', robotParts.catch({}), {});
