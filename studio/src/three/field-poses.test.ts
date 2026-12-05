import { expect, test } from 'vite-plus/test';
import { driverEye } from '@/three/field-poses';
import { fieldSeason } from '@/widgets/field/seasons';

// Red's stations mirror blue's on 2024's mirrored field, and are turned a half turn on 2026's
test.each([
	['2024', 7.25, 7.25],
	['2026', 7.114, 0.955],
])('driver station 1 on the %s field', (year, blueY, redY) => {
	const season = fieldSeason(year);
	expect(driverEye({ alliance: 'blue', number: 1 }, season).y).toBeCloseTo(blueY, 1);
	expect(driverEye({ alliance: 'red', number: 1 }, season).y).toBeCloseTo(redY, 1);
});
