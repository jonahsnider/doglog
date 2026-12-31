// Studio's own controls that extensions can use, see the extension-ui spec
import { type ComponentType, lazy } from 'react';
import { EntryIcon, TimeDisplay, ValueDisplay } from './displays';
import type { RendererProps } from '../../../../../packages/extension-sdk/src/renderer';

const pickers = () => import('./pickers');

type Controls = Omit<RendererProps, 'widget'>;

export const controls: { readonly [Name in keyof Controls]: ComponentType<Controls[Name]> } = {
	entryIcon: EntryIcon,
	valueDisplay: ValueDisplay,
	timeDisplay: TimeDisplay,
	entryPicker: lazy(async () => ({ default: (await pickers()).EntryPicker })),
	sourcePicker: lazy(async () => ({ default: (await pickers()).SourcePicker })),
	timeRangePicker: lazy(async () => ({ default: (await pickers()).TimeRangePicker })),
	// The scope's root theme is all it needs
	theme: () => null,
};
