import { preload } from 'react-dom';
import { prefetchSeasonModel } from '@/widgets/field/season-files';
import { currentSeason, type FieldSeason } from '@/widgets/field/seasons';

export const loadField3d = async () => ({ default: (await import('@/widgets/field/field-3d')).Field3d });

/** Start downloading `season`'s field model without waiting for its renderer to load. */
export function preloadField3d(season: FieldSeason): void {
	if (season === currentSeason && season.model !== undefined) {
		preload(season.model, { as: 'fetch', crossOrigin: 'anonymous', fetchPriority: 'low' });
	} else {
		prefetchSeasonModel(season);
	}
	// A failed preload shouldn't fail navigation; the mounted widget handles its own load errors.
	void loadField3d().catch(() => undefined);
}
