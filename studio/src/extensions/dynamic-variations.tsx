import { useState } from 'react';
import { useVariations } from './use-variations';
import { DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { MenuEntries, type MenuEntry } from '@/components/app-context-menu';

export function DynamicVariations({ load }: { load: (signal: AbortSignal) => Promise<MenuEntry[]> }) {
	// Live data can rebuild the parent menu. Keep the trigger from when this submenu opened.
	const [onOpen] = useState(() => load);
	const result = useVariations(onOpen);
	return result?.message === undefined ? (
		<MenuEntries items={result?.items ?? []} />
	) : (
		<DropdownMenuItem label={result.message} isDisabled />
	);
}
