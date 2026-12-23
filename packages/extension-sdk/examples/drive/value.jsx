import { useBinding, useValue, useOption } from '@team581/doglog-studio-extension/widget';
import { createRoot } from 'react-dom/client';

function Value() {
	const entry = useBinding('velocity');
	const value = useValue(entry);
	const [units] = useOption('units');
	if (!entry) return 'Add a numeric entry.';
	return (
		<strong>
			{value?.toFixed(2) ?? '—'} {units}
		</strong>
	);
}
createRoot(document.getElementById('root')).render(<Value />);
