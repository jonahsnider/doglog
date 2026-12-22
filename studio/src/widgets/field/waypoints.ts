import { pieces } from './game-pieces';
import { fieldSeasons } from './seasons';

type Waypoint = { name: string; x: number; y: number; z: number };

/**
 * Meters from the blue wall corner in WPILib's 2026 frame. Measurements come from the
 * FIRST field models in seasons/field-*.glb. Each seasons/<year>.ts links the original
 * CAD and the WPILib AprilTag layout used by scripts/field.ts to align it.
 */
export function fieldWaypoints(year: number, stagedGamePieces = true): Waypoint[] {
	const season = fieldSeasons.find((field) => field.year === year);
	if (!season) {
		return [];
	}
	const { length, width, mirrored } = season;
	const points: Waypoint[] = [];
	function both(name: string, x: number, y: number, z: number) {
		points.push(
			{ name: `Blue ${name}`, x, y, z },
			{ name: `Red ${name}`, x: length - x, y: mirrored ? y : width - y, z },
		);
	}

	switch (year) {
		case 2023:
			if (stagedGamePieces) {
				// Number the four starting positions from the scoring table, as for the grid.
				for (const [index, piece] of (['cube', 'cone', 'cone', 'cube'] as const).entries()) {
					both(`staged ${piece} (${index + 1})`, 7.068, 0.918 + index * 1.2192, pieces[piece].height / 2);
				}
			}
			// Count from the scoring table side. Use the carpet, cube shelves and cone pole tips.
			for (let i = 0; i < 9; i++) {
				const y = 0.511 + i * 0.5588;
				const cube = i % 3 === 1;
				const node = `grid column ${i + 1}`;
				both(`${node} (hybrid)`, 1.193, y, 0);
				both(`${node} (mid ${cube ? 'cube' : 'cone'})`, 0.801, y, cube ? 0.522 : 0.86);
				both(`${node} (high ${cube ? 'cube' : 'cone'})`, cube ? 0.356 : 0.369, y, cube ? 0.826 : 1.165);
			}
			both('charge station', 3.887, 2.743, 0.234);
			both('single substation', length - 2.317, width, 0.708);
			// The movable shelves (GE-23110-01) are offset differently at each end.
			points.push(
				{ name: 'Blue double substation (inner)', x: length - 0.127, y: 6.205, z: 0.948 },
				{ name: 'Blue double substation (outer)', x: length - 0.127, y: 7.34, z: 0.948 },
				{ name: 'Red double substation (inner)', x: 0.127, y: 6.128, z: 0.948 },
				{ name: 'Red double substation (outer)', x: 0.127, y: 7.454, z: 0.948 },
			);
			break;
		case 2024:
			if (stagedGamePieces) {
				const z = pieces.note.height / 2;
				for (let i = 0; i < 3; i++) {
					both(`staged note ${i + 1}`, 2.896, 4.1044 + i * 1.4478, z);
				}
				for (let i = 0; i < 5; i++) {
					points.push({ name: `Centerline note ${i + 1}`, x: length / 2, y: 0.7516 + i * 1.6764, z });
				}
			}
			// Centers of the three truss base plates at carpet level.
			both('stage truss (alliance wall)', 3.379, width / 2, 0);
			both('stage truss (amp side)', 5.613, 5.395, 0);
			both('stage truss (source side)', 5.613, 2.816, 0);
			// Midpoint of the sloped opening between the wall and the projecting lip.
			both('speaker opening', 0.229, 5.548, 2.05);
			both('subwoofer (center)', 0.916, 5.548, 0.111);
			both('subwoofer (amp side)', 0.461, 6.334, 0.111);
			both('subwoofer (source side)', 0.461, 4.761, 0.111);
			both('amp', 1.84, width, 0.895);
			both('source', length - 0.903, 0.555, 1.011);
			// The tag centers mark the stage faces below the trap openings.
			for (const [side, x, y] of [
				['center', 5.321, 4.106],
				['amp side', 4.641, 4.498],
				['source side', 4.641, 3.713],
			] as const) {
				both(`stage (${side})`, x, y, 1.321);
				both(`trap (${side})`, x, y, 1.669);
			}
			break;
		case 2025:
			// Start at the face nearest the drivers. Rotate the AB face around the reef
			// center in 60-degree steps. A is on the driver's left when facing the reef.
			for (const [face, pair] of ['AB', 'CD', 'EF', 'GH', 'IJ', 'KL'].entries()) {
				const angle = (face * Math.PI) / 3;
				const reef = (name: string, radius: number, offset: number, z: number) => {
					both(
						name,
						4.489 - radius * Math.cos(angle) - offset * Math.sin(angle),
						4.026 - radius * Math.sin(angle) + offset * Math.cos(angle),
						z,
					);
				};
				for (const letter of pair) {
					const offset = letter === pair[0] ? 0.165 : -0.165;
					// L1 is the trough. L2 through L4 are the centers of the branch ends (GE-25301).
					reef(`reef ${letter} (L1)`, 0.7, offset, 0.437);
					reef(`reef ${letter} (L2)`, 0.777, offset, 0.792);
					reef(`reef ${letter} (L3)`, 0.777, offset, 1.195);
					reef(`reef ${letter} (L4)`, 0.779, offset, 1.827);
				}
				if (stagedGamePieces) {
					reef(`reef ${pair} algae`, 0.679, 0, face % 2 === 0 ? 1.313 : 0.909);
				}
			}
			if (stagedGamePieces) {
				both('staged algae (left)', 1.219, 5.855, 0.496);
				both('staged algae (center)', 1.219, 4.026, 0.496);
				both('staged algae (right)', 1.219, 2.197, 0.496);
			}
			both('processor', 5.988, 0, 0.432);
			both('coral station (left)', 0.845, width - 0.647, 1.032);
			both('coral station (right)', 0.845, 0.647, 1.032);
			// Aim over the net rim at each cage's lateral position.
			both('barge net (outer)', length / 2, 7.26, 2.239);
			both('barge net (center)', length / 2, 6.169, 2.239);
			both('barge net (inner)', length / 2, 5.079, 2.239);
			break;
		case 2026:
			both('hub opening', 4.626, width / 2, 1.829);
			// Cross under the trench beam on the carpet or over the crest of the bump.
			both('trench (left)', 4.626, width - 0.64, 0);
			both('trench (right)', 4.626, 0.64, 0);
			both('bump (left)', 4.626, width - 2.512, 0.165);
			both('bump (right)', 4.626, 2.512, 0.165);
			// Center of the staged fuel inside the depot rails.
			both('depot', 0.305, 5.965, 0.075);
			both('outpost', 0, 0.666, 0.803);
			both('tower (L1)', 1.062, 3.746, 0.685);
			both('tower (L2)', 1.062, 3.746, 1.143);
			both('tower (L3)', 1.062, 3.746, 1.6);
			break;
	}
	return points;
}
