import { expect, test } from 'vite-plus/test';
import { parseUnit, structFieldUnit } from '../src/index.ts';

test("WPILib struct fields have units, other fields don't", () => {
	expect(structFieldUnit('Translation2d', 'x')).toBe('m');
	expect(parseUnit(structFieldUnit('ArmFeedforward', 'kv')!)?.label).toBe('V*s/rad');
	// Nested structs and fields whose unit depends on their use
	expect(structFieldUnit('Pose2d', 'translation')).toBeUndefined();
	expect(structFieldUnit('TrapezoidProfileState', 'position')).toBeUndefined();
	expect(structFieldUnit('Translation2d', 'toString')).toBeUndefined();
});
