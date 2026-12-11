import { expect, test } from 'vite-plus/test';
import { type EntryInfo, getEntryKind } from '../../data/entry-kind.ts';
import { fieldRoles, gamePieces } from './roles.ts';

function entry(name: string, type: string): EntryInfo {
	return { name, type, kind: getEntryKind(type), metadata: {} };
}

test.each([
	['/Drive/Pose', 'struct:Pose2d', ['robot', 'ghost', 'point', ...gamePieces]],
	['/Vision/CameraPose', 'struct:Pose3d', ['robot', 'ghost', 'point', 'camera', ...gamePieces]],
	['/Vision/TagPoses', 'struct:Pose3d[]', ['points', 'path', 'parts', ...gamePieces]],
	['/RealOutputs/FinalComponentPoses', 'struct:Pose3d[]', ['parts', 'points', 'path', ...gamePieces]],
	['/PathPlanner/activePath', 'struct:Pose2d[]', ['path', 'points', ...gamePieces]],
	['/Auto/Trajectory', 'struct:Pose3d[]', ['path', 'points', 'parts', ...gamePieces]],
	// Only the last part of the name counts
	['/Trajectory/Targets', 'struct:Pose2d[]', ['points', 'path', ...gamePieces]],
	['/Auto/Waypoints', 'struct:Translation2d[]', ['path', 'points', ...gamePieces]],
	['/Vision/NotePosition', 'struct:Translation3d', ['point', ...gamePieces]],
	['/Auto/ShootingZone', 'struct:Rectangle2d', ['shape']],
	['/Vision/Obstacles', 'struct:Ellipse2d[]', ['shape']],
	['/Drive/Speeds', 'struct:ChassisSpeeds', []],
])('%s (%s) can be drawn as %j', (name, type, roles) => {
	expect(fieldRoles(entry(name, type)).map((role) => role.id)).toEqual(roles);
});
