import type { Season } from './season.ts';

export default {
	year: 2023,
	length: 16.54175,
	width: 8.0137,
	driverStations: [4.618, 2.789, 0.96],
	mirrored: true,
	aprilTagLayout:
		'https://raw.githubusercontent.com/wpilibsuite/allwpilib/v2026.2.2/apriltag/src/main/native/resources/edu/wpi/first/apriltag/2023-chargedup.json',
	aprilTagFamily: 'tag16h5',
	cad: {
		source: 'https://firstfrc.blob.core.windows.net/frc2023/FieldAssets/CHARGEDUP2023Field-STEP.zip',
		carpet: /^FE-2023-01$/u,
		// The guardrails, alliance walls, and the substations along them
		perimeter: /^(?:FE-2023-0[234]|GE-23100_|GE-232[07]0$)/u,
		// Cones and cubes
		gamePieces: [{ part: /^GE-2370[01]$/u, shape: 'mesh' }],
		allianceTape:
			/^(?:Loading Station|Scoring) Zone Tape Line_|^Tape_(?:AllianceAreaFront|GridFront|SubstationAreaOuter|AllianceSubstationDivider)_/u,
		// The polycarbonate of the guardrails, driver stations, AprilTags' bases, grids, substations, barriers, and charge
		// stations, with the charge stations' logo, which the CAD has blank
		clear:
			/^(?:FE-000(?:0[89]|1[02]|44|80)|GE-230(?:3[6-9]|7[679]|89|9[1489])|GE-231(?:0[78]|12|18|21)|GE-232(?:1[34]|36|4[126])|GE-233(?:15_Alt1|2[0134]|22-Vinyl|4[37])|GE-23402)$/u,
		// The human players' cones and cubes, staged on pallets behind the alliance walls
		hidden: /^Scoring Table$|^FE-00081-Vinyl|^gamePieceStagingLayout/u,
		aprilTags: /^FE-00081-Vinyl/u,
	},
	image: {
		// 2160p "Light" render
		source: 'https://www.chiefdelphi.com/t/2023-top-down-field-renders/421365',
		// The render is 160 px/m. Its guardrails' inside faces, and the grid fronts' tape, which is in front of the alliance
		// walls, so they're placed from the tape's position in the CAD.
		boundary: { left: 596.65, top: 438.85, right: 3243.33, bottom: 1721.05 },
		redLeft: true,
	},
} satisfies Season;
