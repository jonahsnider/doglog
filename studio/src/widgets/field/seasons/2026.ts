import type { Season } from './season.ts';

export default {
	year: 2026,
	length: 16.541,
	width: 8.069,
	driverStations: [7.114, 5.285, 2.206],
	mirrored: false,
	aprilTagLayout:
		'https://raw.githubusercontent.com/wpilibsuite/allwpilib/v2026.2.2/apriltag/src/main/native/resources/edu/wpi/first/apriltag/2026-rebuilt-welded.json',
	match: { auto: 20, delay: 3, teleop: 140 },
	aprilTagFamily: 'tag36h11',
	cad: {
		source: 'https://firstfrc.blob.core.windows.net/frc2026/FieldAssets/FE-2026-rev-rebuilt-playing-field.step',
		carpet: /carpet/iu,
		perimeter: /^FE-2026-02: Welded Perimeter Assy/u,
		gamePieces: [{ part: /^GE-26900: Fuel/u, shape: 'sphere' }],
		// The hubs' nets
		netting: /^GE-26318: Hub Net/u,
		// Placeholder blocks outside the field, which hide the field from the default view, and tape under the carpet
		hidden: /scoring table|seaming tape|apriltag vinyl/iu,
		aprilTags: /apriltag vinyl/iu,
		seamTape: /gaffer tape, black/iu,
	},
} satisfies Season;
