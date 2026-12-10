import { expect, test } from 'vite-plus/test';
import { type EntryInfo, getEntryKind } from '../../data/entry-kind.ts';
import { swerveRoles } from './roles.ts';

function entry(name: string, type: string): EntryInfo {
	return { name, type, kind: getEntryKind(type), metadata: {} };
}

test.each([
	['/Drive/Speeds', 'struct:ChassisSpeeds', ['speeds', 'fieldSpeeds']],
	['/Drive/FieldRelativeSpeeds', 'struct:ChassisVelocities', ['fieldSpeeds', 'speeds']],
	// Only the last part of the name counts
	['/Field/Speeds', 'struct:ChassisSpeeds', ['speeds', 'fieldSpeeds']],
	['/Drive/MeasuredStates', 'struct:SwerveModuleState[]', ['states']],
])('%s (%s) can be drawn as %j', (name, type, roles) => {
	expect(swerveRoles(entry(name, type)).map((role) => role.id)).toEqual(roles);
});
