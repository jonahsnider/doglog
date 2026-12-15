import { classic } from 'torph';
import { words } from 'torph/plugins/words';
import { TextMorph as Torph, type TextMorphProps } from 'torph/react';
import { useSelector } from '@tanstack/react-store';
import { duration, easing } from '@/lib/motion';
import { settingsStore } from '@/settings';

// Let classic claim numbers before words claims all remaining text.
const wordPlugins = [classic(), words()];

/**
 * torph is patched to add its stylesheet once instead of with its first instance and remove it with its last, since
 * changing the document's stylesheets ends WebKit's transitions of registered custom properties early, like the sidebar's
 */
export function TextMorph({ byLetter = false, ...props }: TextMorphProps & { byLetter?: boolean }) {
	const reduceMotion = useSelector(settingsStore, (settings) => settings.reduceMotion);
	return (
		<Torph
			duration={duration.fast * 1000}
			ease={`cubic-bezier(${easing.standard.join(', ')})`}
			plugins={byLetter ? undefined : wordPlugins}
			{...props}
			disabled={reduceMotion || props.disabled === true}
		/>
	);
}
