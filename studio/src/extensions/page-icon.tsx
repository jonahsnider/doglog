import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { createElement, Fragment, type SVGProps, useEffect } from 'react';
import type icons from 'virtual:lucide-icons';
import type { PageItem } from './pages';
import { pageWidgetType } from './registration';

const iconsStore = createAtom<typeof icons | undefined>(undefined);
let loading: Promise<void> | undefined;

function loadIcons() {
	loading ??= import('virtual:lucide-icons').then(
		({ default: loaded }) => iconsStore.set(loaded),
		() => {
			// Offline before it was cached, the next page to need it tries again
			loading = undefined;
		},
	);
}

/** A page's Lucide icon, or its widget's icon if it doesn't name one that exists */
export function PageIcon({
	item: { extension, page, widget },
	...props
}: SVGProps<SVGSVGElement> & { item: PageItem }) {
	const { icon } = page;
	const loaded = useSelector(iconsStore);
	useEffect(() => {
		if (icon !== undefined) {
			loadIcons();
		}
	}, [icon]);
	const shapes = icon !== undefined && loaded && Object.hasOwn(loaded, icon) ? loaded[icon] : undefined;
	if (!shapes && (icon === undefined || loaded)) {
		const { icon: WidgetIcon } = pageWidgetType(extension, widget);
		return <WidgetIcon {...props} />;
	}
	// Empty while loading, so it doesn't change from one icon to another
	return (
		<svg
			width="24"
			height="24"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			{...props}
		>
			{shapes && createElement(Fragment, null, ...shapes.map(([tag, attributes]) => createElement(tag, attributes)))}
		</svg>
	);
}
