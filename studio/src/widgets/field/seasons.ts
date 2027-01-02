// The fields the field widget can draw, one for each season, found from the modules and files in `./seasons`, see
// `scripts/field.ts`
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { supportsExtensions } from '@/embed/mode';
import type { ExtensionFiles } from '@/extensions/files';
import { type AprilTagFamily, aprilTagFamilies } from '@/three/apriltag-patterns';
import type { FieldSize, Season } from '@/widgets/field/seasons/season';
import type { FieldDefinition } from '../../../../packages/extension-sdk/src/protocol';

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
		/** The Season option's value: a year, or an extension's ID, a colon, and its field's ID */
		readonly id: string;
		readonly name: string;
		/** `undefined` for an extension's field */
		readonly year: number | undefined;
		/**
		 * URLs of its 3D model, top-down drawing of it, and drawing of its staged game pieces to draw over it, `undefined`
		 * until they've been built. An extension's are paths in its package, read from `files`.
		 */
		readonly model: string | undefined;
		readonly image: string | undefined;
		readonly gamePieces: string | undefined;
		/** `undefined` for an extension's field that doesn't say */
		readonly aprilTags: AprilTagFamily | undefined;
		readonly files?: ExtensionFiles;
	};

const newestYear = Math.max(...Object.values(modules).map(({ year }) => year));

/**
 * The desktop app leaves past seasons' files out, see `vite.config.ts`, so it downloads the website's copies. They have
 * the same content hashes when built from the same commit.
 */
function seasonFile(url: string | undefined, year: number): string | undefined {
	return STUDIO_NATIVE && !import.meta.env.DEV && url !== undefined && year !== newestYear
		? new URL(url, 'https://doglog.studio').href
		: url;
}

export const fieldSeasons: readonly FieldSeason[] = Object.values(modules)
	.map(({ year, length, width, driverStations, mirrored, match, aprilTagFamily }) => ({
		id: String(year),
		name: String(year),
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

/** Fields from extensions, `undefined` until installed extensions have loaded */
export const extensionSeasons = createAtom<readonly FieldSeason[] | undefined>(supportsExtensions ? undefined : []);

/** A field from an extension's manifest, whose files are read from its package */
export function extensionSeason(extensionId: string, field: FieldDefinition, files: ExtensionFiles): FieldSeason {
	const { id, name, length, width, image, model, aprilTagFamily, mirrored = false } = field;
	return {
		id: `${extensionId}:${id}`,
		name,
		year: undefined,
		length,
		width,
		driverStations: field.driverStations ?? [(width * 5) / 6, width / 2, width / 6],
		mirrored,
		image,
		model,
		gamePieces: undefined,
		aprilTags: aprilTagFamily && aprilTagFamilies[aprilTagFamily],
		files,
	};
}

function findSeason(id: string | undefined, extensions: readonly FieldSeason[] = []): FieldSeason | undefined {
	return id === undefined ? currentSeason : [...fieldSeasons, ...extensions].find((season) => season.id === id);
}

/**
 * The season picked or inferred in the field widget's Season option, `undefined` when Studio doesn't have it, ex. it's
 * from an extension that isn't installed
 */
export function fieldSeason(id: string | undefined): FieldSeason | undefined {
	return findSeason(id, extensionSeasons.get());
}

/** See `fieldSeason()`, `loading` while the season could still be from an extension that hasn't loaded */
export function useFieldSeason(id: string | undefined): FieldSeason | 'loading' | undefined {
	const extensions = useSelector(extensionSeasons);
	return findSeason(id, extensions) ?? (extensions === undefined && id?.includes(':') === true ? 'loading' : undefined);
}
