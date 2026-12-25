import { useSelector } from '@tanstack/react-store';
import { useEffect, useState } from 'react';
import { revealEntryStore } from './editing';
import { entryLocation, type sectionEntryTree } from './tree';

export function useEntryReveal(
	sectioned: ReturnType<typeof sectionEntryTree>,
	expand: (location: { parents: string[] }, hidden: boolean) => void,
) {
	const request = useSelector(revealEntryStore);
	const [handled, setHandled] = useState<typeof request>();
	const [target, setTarget] = useState<{ value: string; hidden: boolean }>();
	if (request && request !== handled) {
		setHandled(request);
		const main = entryLocation(sectioned.items, request.name);
		const location = main ?? entryLocation(sectioned.hidden, request.name);
		if (location) {
			expand(location, !main);
			setTarget({ value: location.value, hidden: !main });
		}
	}
	useEffect(() => {
		if (request && request === revealEntryStore.get()) {
			revealEntryStore.set(undefined);
		}
	}, [request]);
	useEffect(() => {
		if (!target) {
			return undefined;
		}
		const timeout = setTimeout(() => setTarget(undefined), 1500);
		return () => clearTimeout(timeout);
	}, [target]);
	return target;
}
