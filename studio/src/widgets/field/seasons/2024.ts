import type { Season } from './season.ts';

export default {
	year: 2024,
	length: 16.541,
	width: 8.211,
	driverStations: [7.249, 3.846, 2.017],
	mirrored: true,
	aprilTagLayout:
		'https://raw.githubusercontent.com/wpilibsuite/allwpilib/v2026.2.2/apriltag/src/main/native/resources/edu/wpi/first/apriltag/2024-crescendo.json',
	aprilTagFamily: 'tag36h11',
	cad: {
		// FIRST's STEP file has no colors, this is exported from FIRST's Onshape document by making a copy of it
		source:
			'https://cad.onshape.com/documents/dcbe49ce579f6342435bc298/w/b93673f5b2ec9c9bdcfec487/e/6ecb2d6b7590f4d1c820d5e3',
		carpet: /^FE-2024-01$/u,
		perimeter: /\(FE-2024-0[2-5]\)/u,
		gamePieces: [{ part: /^Note$/u, shape: 'mesh' }],
		// The stages' AprilTag stickers aren't in an AprilTag assembly
		hidden: /^Scoring Table$|^AprilTag \(FE-00083\)|^FE-00083_ID\d+$/u,
		aprilTags: /^FE-00083_ID\d+$/u,
	},
	image: {
		source:
			'https://github.com/wpilibsuite/allwpilib/blob/v2026.2.2/fieldImages/src/main/native/resources/edu/wpi/first/fields/2024-field.png',
		boundary: { left: 150.2, top: 79.1, right: 2961.8, bottom: 1476.9 },
		redLeft: false,
	},
} satisfies Season;
