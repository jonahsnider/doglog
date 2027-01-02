// The fields extensions add to the field widget's Season option, see the extensions spec's contribute fields
import { extensionSeason, extensionSeasons, type FieldSeason } from '@/widgets/field/seasons';
import type { FieldDefinition } from '../../../packages/extension-sdk/src/protocol';
import { filesOf } from './files';
import { type Extension, getExtensions, watchExtensions } from './manager';

/** An extension's fields as they're sent to frames, which ask for their files */
export type ContributedFields = {
	readonly extension: string;
	readonly revision: string;
	readonly fields: readonly FieldDefinition[];
};

const withFields = () => getExtensions().filter(({ active, manifest }) => active && (manifest.fields?.length ?? 0) > 0);

export function contributedFields(): ContributedFields[] {
	return withFields().map((extension) => ({
		extension: extension.manifest.id,
		revision: filesOf(extension).revision,
		fields: extension.manifest.fields ?? [],
	}));
}

/** Unchanged extensions keep their seasons, so widgets showing them don't start over when another one changes */
const seasons = new WeakMap<Extension, readonly FieldSeason[]>();

function seasonsOf(extension: Extension): readonly FieldSeason[] {
	let found = seasons.get(extension);
	if (!found) {
		const { id, fields = [] } = extension.manifest;
		found = fields.map((field) => extensionSeason(id, field, filesOf(extension)));
		seasons.set(extension, found);
	}
	return found;
}

function update(): void {
	extensionSeasons.set(withFields().flatMap((extension) => seasonsOf(extension)));
}

/** Call once installed extensions have loaded, until then widgets wait instead of saying a field is missing */
export function startExtensionFields(): void {
	watchExtensions(update);
	update();
}
