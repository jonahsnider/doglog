// The fields the field widget can draw, one for each season, found from the modules and files in `./seasons`, see
// `scripts/field.ts`
import { type AprilTagFamily, aprilTagFamilies } from '@/three/apriltag-patterns';
import type { FieldSize, Season } from '@/widgets/field/seasons/season';

const modules = import.meta.glob<Season>('./seasons/[0-9][0-9][0-9][0-9].ts', { eager: true, import: 'default' });
const models = import.meta.glob<string>('./seasons/field-*.glb', { eager: true, query: '?url', import: 'default' });
const images = import.meta.glob<string>('./seasons/field-[0-9][0-9][0-9][0-9].svg', {
	eager: true,
	query: '?url',
	import: 'default',
});
const gamePieceImages = import.meta.glob<string>('./seasons/field-*-game-pieces.svg', {
	eager: true,
	query: '?url',
	import: 'default',
});

export type FieldSeason = FieldSize &
	Pick<Season, 'driverStations' | 'mirrored' | 'match'> & {
		readonly year: number;
		/**
		 * URLs of its 3D model, top-down drawing of it, and drawing of its staged game pieces to draw over it, `undefined`
		 * until they've been built
		 */
		readonly model: string | undefined;
		readonly image: string | undefined;
		readonly gamePieces: string | undefined;
		readonly aprilTags: AprilTagFamily;
	};

const newestYear = Math.max(...Object.values(modules).map(({ year }) => year));

/**
 * The desktop app leaves past seasons' files out, see `vite.config.ts`, so it downloads the website's copies. They have
 * the same content hashes when built from the same commit.
 */
function seasonFile(url: string | undefined, year: number): string | undefined {
	return STUDIO_DESKTOP && !import.meta.env.DEV && url !== undefined && year !== newestYear
		? new URL(url, 'https://doglog.studio').href
		: url;
}

export const fieldSeasons: readonly FieldSeason[] = Object.values(modules)
	.map(({ year, length, width, driverStations, mirrored, match, aprilTagFamily }) => ({
		year,
		length,
		width,
		driverStations,
		mirrored,
		match,
		model: seasonFile(models[`./seasons/field-${year}.glb`], year),
		image: seasonFile(images[`./seasons/field-${year}.svg`], year),
		gamePieces: seasonFile(gamePieceImages[`./seasons/field-${year}-game-pieces.svg`], year),
		aprilTags: aprilTagFamilies[aprilTagFamily],
	}))
	.toSorted((a, b) => a.year - b.year);

/** The newest season, the only one bundled with Studio, see the widget-field spec's past seasons offline */
export const currentSeason = fieldSeasons.at(-1)!;

/** The season picked or inferred in the field widget's Season option, the current one if it's not a season */
export function fieldSeason(year: string | undefined): FieldSeason {
	return fieldSeasons.find((season) => String(season.year) === year) ?? currentSeason;
}
