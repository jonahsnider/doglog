import { useBinding, useValue } from '@team581/doglog-studio-extension/widget';
import { createRoot } from 'react-dom/client';

function Swerve() {
	const entry = useBinding('modules');
	const modules = useValue(entry);
	if (!entry) return 'Add a SwerveModuleState array.';
	if (!Array.isArray(modules) || modules.length !== 4) return 'Waiting for four modules…';
	// Front left, front right, rear left, rear right. Forward points up.
	return (
		<svg viewBox="-100 -100 200 200" aria-label="Wheel angles and signed speeds">
			<rect x="-50" y="-50" width="100" height="100" stroke="currentColor" fill="none" opacity=".35" />
			{modules.map(({ speed, angle }, index) => (
				<g
					key={index}
					transform={`translate(${index % 2 ? 50 : -50} ${index < 2 ? -50 : 50}) rotate(${(-angle.value * 180) / Math.PI})`}
				>
					<rect x="-9" y="-17" width="18" height="34" rx="5" fill="currentColor" />
					<line className="accent" y2={-Math.max(-43, Math.min(43, speed * 9))} strokeWidth="6" strokeLinecap="round" />
				</g>
			))}
		</svg>
	);
}
createRoot(document.getElementById('root')).render(<Swerve />);
