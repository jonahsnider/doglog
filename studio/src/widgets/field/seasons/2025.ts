import type { Season } from './season.ts';

export default {
	year: 2025,
	length: 17.548,
	width: 8.052,
	driverStations: [5.848, 4.026, 2.204],
	mirrored: false,
	aprilTagLayout:
		'https://raw.githubusercontent.com/wpilibsuite/allwpilib/v2026.2.2/apriltag/src/main/native/resources/edu/wpi/first/apriltag/2025-reefscape-welded.json',
	aprilTagFamily: 'tag36h11',
	cad: {
		source: 'https://firstfrc.blob.core.windows.net/frc2025/FieldAssets/2025Field-STEP.zip',
		carpet: /^FE-2024-01$/u,
		perimeter: /^(?:FE-2025-0[23]|FE-00003$)/u,
		gamePieces: [
			// Coral
			{ part: /^GE-25500$/u, shape: 'mesh' },
			// Algae, which the CAD has bright green, in the teal of WPILib's render
			{ part: /^GE-25501$/u, shape: 'mesh', color: '#43b1a4' },
		],
		// The barge's and alliance areas' tape, and the reefs' and processors', which are named the same for both alliances
		allianceTape: /^tape_(?:Truss[12]|AllianceStationSmall)_|^tape_goal$|^Processor (?:Trip )?Tape$/u,
		// The polycarbonate of the guardrails, coral stations, processors, barge, and reefs
		clear:
			/^(?:Extra Wall Panel Briweld|FE-000(?:0[89]|10|44)|GE-250(?:0[7-9]|17|2[01])|GE-251(?:0[58]|1[15]|2[12])|GE-2520[78]|GE-25209-Vinyl|GE-25210|GE-25211_Vinyl|GE-25306)$/u,
		// The barge's net
		netting: /^GE-25228$/u,
		colors: [
			// The reefs' branches, purple instead of gray
			{ part: /^GE-25301$/u, color: '#b850b4' },
			// The reefs' base and trough panels, black instead of gray
			{ part: /^GE-2530[24]$|^GE-2531[13-6]$/u, color: '#141416' },
		],
		hidden: /^Scoring Table$|^FE-00083-Vinyl/u,
		aprilTags: /^FE-00083-Vinyl/u,
	},
	image: {
		source:
			'https://github.com/wpilibsuite/allwpilib/blob/v2026.2.2/fieldImages/src/main/native/resources/edu/wpi/first/fields/2025-field.png',
		boundary: { left: 535.1, top: 291.9, right: 3465.9, bottom: 1638.2 },
		redLeft: false,
	},
} satisfies Season;
