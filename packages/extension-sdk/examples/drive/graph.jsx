import { useBinding, useSamples, useTimeline } from '@team581/doglog-studio-extension/widget';
import { createRoot } from 'react-dom/client';

function Graph() {
	const entry = useBinding('velocity');
	const samples = useSamples(entry);
	const timeline = useTimeline();
	const range = timeline.visibleRange ?? timeline.range;
	if (!entry) return 'Add a numeric entry.';
	if (!samples?.length || !range || range.end <= range.start) return 'Waiting for samples…';

	// Bound the drawing cost even for long logs.
	const span = range.end - range.start;
	const points = [];
	for (let x = 0; x <= 500; x++) {
		const value = samples.valueAt(range.start + (span * x) / 500);
		if (Number.isFinite(value)) points.push({ x, value });
	}
	if (!points.length) return 'No samples in view.';
	const scale = Math.max(...points.map((point) => Math.abs(point.value))) || 1;
	const cursor = ((timeline.time - range.start) * 500) / span;
	return (
		<svg viewBox="0 0 500 200" preserveAspectRatio="none" aria-label={entry.name}>
			<path d="M0 100H500" stroke="currentColor" opacity=".3" />
			<polyline
				className="accent"
				strokeWidth="2"
				fill="none"
				points={points.map(({ x, value }) => x + ',' + (100 - (95 * value) / scale)).join(' ')}
			/>
			{Number.isFinite(cursor) && <line x1={cursor} x2={cursor} y2="200" stroke="currentColor" />}
		</svg>
	);
}
createRoot(document.getElementById('root')).render(<Graph />);
