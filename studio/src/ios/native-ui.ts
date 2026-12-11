// The iOS app's native controls, see `src-tauri/native-ui/ios/Sources/NativeUiPlugin.swift`
import { addPluginListener, invoke } from '@tauri-apps/api/core';

/** A rectangle in the page's coordinates, which native views are placed at */
export type Anchor = { x: number; y: number; width: number; height: number };

export type NativeMenuItem = {
	/** What the menu resolves with when it's chosen, unset for submenus and sections */
	id?: string;
	title: string;
	subtitle?: string;
	/** An SF Symbol */
	systemImage?: string;
	destructive?: boolean;
	disabled?: boolean;
	checked?: boolean;
	/** A submenu, or a section of the menu when `inline` */
	children?: NativeMenuItem[];
	inline?: boolean;
};

export type NativeTab = { id: string; title: string; systemImage: string };

export function anchorOf(element: Element): Anchor {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { x: left, y: top, width, height };
}

/** Shows a menu from `anchor`, resolving with the chosen item's ID, or `null` if it's closed */
export async function showNativeMenu(anchor: Anchor, items: NativeMenuItem[]): Promise<string | null> {
	const { id } = await invoke<{ id: string | null }>('plugin:native-ui|menu', { anchor, items });
	return id;
}

/** Shows, updates, or hides the tab bar, resolving with how far up from the screen's bottom it reaches */
export async function setNativeTabs(
	tabs: NativeTab[],
	selected: string | undefined,
	visible: boolean,
): Promise<number> {
	const { height } = await invoke<{ height: number }>('plugin:native-ui|tabs', {
		tabs,
		selected,
		visible,
	});
	return height;
}

export function onNativeTabSelected(handler: (id: string) => void) {
	return addPluginListener<{ id: string }>('native-ui', 'tabSelected', ({ id }) => handler(id));
}

/** Shows the share sheet for the file at `path`, which saves it to Files among other things */
async function shareFile(path: string, anchor?: Anchor): Promise<boolean> {
	const { completed } = await invoke<{ completed: boolean }>('plugin:native-ui|share', {
		path,
		anchor,
	});
	return completed;
}

/** Shows the share sheet for `file`, saved as `name` in the temporary folder first */
export async function shareBlob(file: Blob, name: string): Promise<boolean> {
	const path = await invoke<string>('save_live_export', await file.arrayBuffer(), {
		headers: { name: btoa(String.fromCodePoint(...new TextEncoder().encode(name))) },
	});
	return shareFile(path);
}
