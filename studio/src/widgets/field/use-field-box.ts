import { useRef, useState } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import type { FieldBox } from '@/widgets/field/geometry';

/** The usable space around the legend and above the readout's chips, for the field and its overlay. */
export function useFieldBox() {
	const boxRef = useRef<HTMLDivElement>(null!);
	const legendRef = useRef<HTMLDivElement>(null!);
	const readoutRef = useRef<HTMLDivElement>(null!);
	const [box, setBox] = useState<FieldBox>({ width: 0, height: 0, legendWidth: 0, legendHeight: 0, bottomInset: 0 });
	const measure = () => {
		// A queued resize can run after React clears the refs.
		const container: HTMLDivElement | null = boxRef.current;
		const legend: HTMLDivElement | null = legendRef.current;
		const readout: HTMLDivElement | null = readoutRef.current;
		if (container === null || legend === null || readout === null) {
			return;
		}
		setBox({
			width: container.clientWidth,
			height: container.clientHeight,
			legendWidth: legend.offsetWidth,
			legendHeight: legend.offsetHeight,
			// The readout is at the bottom of an overlay the size of the box
			bottomInset: container.clientHeight - readout.offsetTop,
		});
	};
	useResizeObserver({ ref: boxRef, onResize: measure });
	useResizeObserver({ ref: legendRef, onResize: measure });
	useResizeObserver({ ref: readoutRef, onResize: measure });
	return { boxRef, legendRef, readoutRef, box };
}
