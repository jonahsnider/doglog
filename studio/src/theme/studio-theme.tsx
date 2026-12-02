import { Theme } from '@astryxdesign/core/theme';
import { useSelector } from '@tanstack/react-store';
import type { ReactNode } from 'react';
import { colorModeStore } from '@/settings';
import { studioTheme } from '@/theme/studio-astryx-theme';

/** Provides the Astryx theme in the color mode from the theme setting */
export function StudioTheme({ children }: { children: ReactNode }) {
	const mode = useSelector(colorModeStore);
	return (
		<Theme theme={studioTheme} mode={mode}>
			{children}
		</Theme>
	);
}
