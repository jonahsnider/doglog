// The options the host page gave the embed, see the embedding spec. Outside an embed they're always the defaults.
import { unitPreferences } from '@doglog/dashboards/data/unit-preferences';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import { themePresets, themes, visualizationPalettes } from '@doglog/dashboards/theme/choices';
import { embedded } from '@/embed/mode';

export const embedOptionsSchema = z.strictObject({
	frameless: z.boolean().default(false),
	timelineBar: z.enum(['visible', 'hidden']).default('visible'),
	cursorControl: z.enum(['shared', 'host']).default('shared'),
	dashboards: z.enum(['single', 'predefined', 'editable']).default('predefined'),
	dashboardSwitcher: z.boolean().default(false),
	entryBrowser: z.boolean().default(false),
	theme: z.enum(themes).optional(),
	themePreset: z.enum(themePresets).optional(),
	themeColor: z
		.string()
		.regex(/^#[\da-f]{6}$/iu)
		.optional(),
	teamNumber: z.int().min(1).max(99_999).optional(),
	highContrast: z.boolean().optional(),
	visualizationPalette: z.enum(visualizationPalettes).optional(),
	reduceMotion: z.boolean().optional(),
	naturalScrolling: z.boolean().optional(),
	timelineAlerts: z.boolean().optional(),
	timelineCompress: z.boolean().optional(),
	timelineShifts: z.boolean().optional(),
});

export const nativeOptions = embedOptionsSchema.extend({
	units: unitPreferences.default({}),
	crashIdentity: z.object({ userId: z.string(), teamId: z.string().nullish() }).nullish(),
	/** The team's Cloud robots, see `cloudRobots()` */
	cloudRobots: z.string().nullish(),
	mediaControls: z.boolean().default(false),
	reduceLiveBandwidth: z.boolean().default(false),
});

export type EmbedOptions = z.output<typeof embedOptionsSchema>;

export const embedOptionsStore = createAtom<EmbedOptions>(embedOptionsSchema.parse({}));

/** Whether users and agents can change dashboards: always outside an embed, and in an embed in `editable` mode */
export function canEditDashboards(): boolean {
	return !embedded || embedOptionsStore.get().dashboards === 'editable';
}

/** The host controls the dashboard frame and surrounding UI only in embeds. */
export function useEmbedParts(): { frameless: boolean; sidebar: boolean; timelineBar: boolean; entryBrowser: boolean } {
	const options = useSelector(embedOptionsStore);
	return {
		frameless: embedded && options.frameless,
		sidebar: !embedded || (options.dashboardSwitcher && options.dashboards !== 'single'),
		timelineBar: !embedded || options.timelineBar === 'visible',
		entryBrowser: !embedded || options.entryBrowser,
	};
}

export function useEditableDashboards(): boolean {
	return useSelector(embedOptionsStore, (options) => !embedded || options.dashboards === 'editable');
}

/** Whether only the host page moves the cursor and changes playback */
export function isHostControlled(): boolean {
	return embedded && embedOptionsStore.get().cursorControl === 'host';
}

export function useHostControlled(): boolean {
	return useSelector(embedOptionsStore, (options) => embedded && options.cursorControl === 'host');
}
