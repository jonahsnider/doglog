import type { EntryInfo } from '@/data/entry-kind';
import { widgetRoles } from '@/widgets/widget-info';
import type { RoleOption, WidgetBinding } from '@/widgets/widget-definition';

export type Role = keyof typeof widgetRoles.swerve;

const roles = Object.values(widgetRoles.swerve).map((role) => role.id);

// WPILib 2027 renamed SwerveModuleState to SwerveModuleVelocity and ChassisSpeeds to ChassisVelocities
const structRoles: Partial<Record<string, Role>> = {
	'struct:SwerveModuleState[]': 'states',
	'struct:SwerveModuleVelocity[]': 'states',
	'struct:SwerveModulePosition[]': 'positions',
	'struct:ChassisSpeeds': 'speeds',
	'struct:ChassisVelocities': 'speeds',
	'struct:Rotation2d': 'heading',
	// A robot's pose is its heading too, so the same entry can be shown on a field
	'struct:Pose2d': 'heading',
	'struct:Pose3d': 'heading',
};

/** Roles an entry can take, the inferred one first. None if the swerve widget doesn't accept it. */
export function swerveRoles(entry: EntryInfo): RoleOption[] {
	const role = entry.kind === 'number' ? 'heading' : structRoles[entry.type];
	if (role === undefined) {
		return [];
	}
	if (role !== 'speeds') {
		return [widgetRoles.swerve[role]];
	}
	// ChassisSpeeds doesn't say which frame it's in, names like `FieldRelativeSpeeds` are field-relative
	const speeds = [widgetRoles.swerve.speeds, widgetRoles.swerve.fieldSpeeds];
	return /field/iu.test(entry.name.slice(entry.name.lastIndexOf('/') + 1)) ? speeds.toReversed() : speeds;
}

/** Whether a role draws chassis speeds, robot-relative or field-relative */
export function isSpeeds(role: Role | undefined): role is 'speeds' | 'fieldSpeeds' {
	return role === 'speeds' || role === 'fieldSpeeds';
}

/** What a binding is used for, `undefined` without an entry */
export function swerveRole(binding: Pick<WidgetBinding, 'role'>): Role | undefined {
	return roles.find((role) => role === binding.role?.id);
}
