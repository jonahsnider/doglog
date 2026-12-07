// What a season's field is built from, by `scripts/field.ts`, see the season modules beside this one. Kept free of
// imports so the script can load the season modules directly.

/** Meters of the render shown around the field's boundary on every side, so the driver stations are cropped */
export const fieldMargin = 0.5;

/** The field's size in meters, inside its guardrails and alliance walls */
export type FieldSize = { readonly length: number; readonly width: number };

/** Pixel edges of the field's boundary in a render: the inside faces of the alliance walls and guardrails */
type Boundary = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };

/**
 * Parts are matched by name. `carpet` matches a part's own name, the others match it or an assembly it's in. Run
 * `pnpm field <year> --step <path>` to list the CAD's assemblies.
 */
type CadParts = {
	readonly carpet: RegExp;
	/** The guardrails and alliance walls, with the driver stations, which the widget can make see-through */
	readonly perimeter: RegExp;
	/**
	 * Game pieces staged at the start of a match, which the widget can hide. Spheres are drawn as one shared sphere,
	 * meshes keep their shape and are drawn once for every copy of the same part. `color` replaces the CAD's color, as
	 * sRGB hex, for pieces it gets wrong.
	 */
	readonly gamePieces: readonly {
		readonly part: RegExp;
		readonly shape: 'sphere' | 'mesh';
		readonly color?: `#${string}`;
	}[];
	/**
	 * Tape the CAD colors the same for both alliances, colored red or blue by the alliance in its name, ex.
	 * `Tape_GridFront_Red`, or else by the alliance whose half of the field it's in
	 */
	readonly allianceTape?: RegExp;
	/**
	 * Clear plastic the CAD colors opaque, for STEP files without transparency, ex. 2023's and 2025's, drawn see-through
	 * so the parts behind it show
	 */
	readonly clear?: RegExp;
	/** Netting the CAD draws as a solid sheet, drawn see-through like the real net, ex. 2025's barge net */
	readonly netting?: RegExp;
	/** Parts the CAD colors differently from the real field, ex. 2025's reefs, recolored as sRGB hex */
	readonly colors?: readonly { readonly part: RegExp; readonly color: `#${string}` }[];
	/** Left out of the model, ex. the scoring table and the AprilTags' stickers, which the widget draws itself */
	readonly hidden: RegExp;
	/** The AprilTags' stickers, used to check the model lines up with WPILib's layout */
	readonly aprilTags: RegExp;
	/** Tape over the carpet's seams, which other tape crosses, lifted less so it stays under it */
	readonly seamTape?: RegExp;
};

export type Season = FieldSize & {
	readonly year: number;
	/**
	 * The centers of the blue driver stations along their alliance wall, in meters from the scoring table's guardrail,
	 * 1 to 3, left to right as the blue drivers see them. `pnpm field` checks them against the CAD.
	 */
	readonly driverStations: readonly [number, number, number];
	/**
	 * Whether red's half of the field mirrors blue's, ex. 2024, rather than being blue's turned a half turn, ex. 2026.
	 * Red's driver stations are placed and numbered the same way.
	 */
	readonly mirrored: boolean;
	/** WPILib's AprilTag layout for the welded field, in WPILib 2026's coordinates. `undefined` until it's published. */
	readonly aprilTagLayout: string | undefined;
	/** The family of the field's AprilTags, from the game manual */
	readonly aprilTagFamily: 'tag16h5' | 'tag36h11';
	/** FIRST's field CAD as a STEP file, passed to `--step` */
	readonly cad?: CadParts & { readonly source: string };
	/** A top-down render of the field, passed to `--image` */
	readonly image?: {
		readonly source: string;
		readonly boundary: Boundary;
		/** Whether the red alliance is on the image's left */
		readonly redLeft: boolean;
	};
};
