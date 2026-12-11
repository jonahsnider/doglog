import { useRef, useState } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import type { FieldBox } from '@/widgets/field/geometry';

/** The usable space around the legend and above the readout's chips, for the field and its overlay. */
export function useFieldBox() {
	const boxRef = useRef<HTMLDivElement>(null!);
	const legendRef = useRef<HTMLDivElement>(null!);
	const readoutRef = useRef<HTMLDivElement>(null!);
	const [box, setBox] = useState<FieldBox>({ width: 0, height: 0, legendWidth: 0, legendHeight: 0, bottomInset: 0 });
	const measure = () =>
		setBox({
			width: boxRef.current.clientWidth,
			height: boxRef.current.clientHeight,
			legendWidth: legendRef.current.offsetWidth,
			legendHeight: legendRef.current.offsetHeight,
			// The readout is at the bottom of an overlay the size of the box
			bottomInset: boxRef.current.clientHeight - readoutRef.current.offsetTop,
		});
	useResizeObserver({ ref: boxRef, onResize: measure });
	useResizeObserver({ ref: legendRef, onResize: measure });
	useResizeObserver({ ref: readoutRef, onResize: measure });
	return { boxRef, legendRef, readoutRef, box };
}
