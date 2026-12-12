import '@fontsource-variable/source-sans-3/index.css';
import { AbsoluteFill, Composition, registerRoot, useCurrentFrame, useVideoConfig } from 'remotion';
// Studio's logo.svg with timing applied to its three foreground elements.
const ramp = (x: number) => Math.max(0, Math.min(1, x));
function Logo({ seconds, erase }: { seconds: number; erase: number }) {
	const progress = ramp((seconds - 0.06) / 0.78);
	const draw = progress * progress * (3 - 2 * progress);
	const cursor = ramp((seconds - 0.79) / 0.24) * (1 - ramp((erase - 0.65) / 0.35));
	const growth = ramp((seconds - 0.79) / 0.22);
	const radius = 16 * (1 - (1 - growth) ** 2) - 2 * ramp((seconds - 1.01) / 0.18);
	const hollow = ramp((seconds - 1.04) / 0.18) * (1 - ramp((erase - 0.8) / 0.14));
	return (
		<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 128 128">
			<defs>
				<clipPath id="clip">
					<path d="M 28,0 H 100 C 118,0 128,10 128,28 V 100 C 128,118 118,128 100,128 H 28 C 10,128 0,118 0,100 V 28 C 0,10 10,0 28,0 Z" />
				</clipPath>
				<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="128">
					<stop offset="0%" stopColor="#6b2322" />
					<stop offset="50%" stopColor="#591616" />
					<stop offset="100%" stopColor="#48090b" />
				</linearGradient>
				<linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="#fff7f6" stopOpacity="0.25" />
					<stop offset="100%" stopColor="#fff7f6" stopOpacity="0.0625" />
				</linearGradient>
				<linearGradient id="playhead" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="128">
					<stop offset="0%" stopColor="#fff7f6" stopOpacity="0.25" />
					<stop offset="25%" stopColor="#fff7f6" stopOpacity="0.875" />
					<stop offset="75%" stopColor="#fff7f6" stopOpacity="0.625" />
					<stop offset="100%" stopColor="#fff7f6" stopOpacity="0.25" />
				</linearGradient>
			</defs>
			<g clipPath="url(#clip)">
				<rect width="128" height="128" fill="url(#bg)" />
				<path
					d="M 30,1 V 127 M 62,1 V 127 M 1,32 H 29 M 31,32 H 61 M 63,32 H 127 M 1,64 H 29 M 31,64 H 61 M 63,64 H 93 M 99,64 H 127 M 1,96 H 29 M 31,96 H 61 M 63,96 H 93 M 99,96 H 127"
					fill="none"
					stroke="#fff7f6"
					strokeOpacity="0.125"
					strokeWidth="2"
				/>
				{/* Fill the grid until the playhead appears. */}
				<g fill="none" stroke="#fff7f6" strokeWidth="2" strokeOpacity=".125">
					<path d="M93 64H99 M93 96H99" opacity={1 - cursor} />
				</g>
				<g opacity={cursor} stroke="url(#playhead)" strokeWidth="6">
					<line x1="96" y1="1" x2="96" y2="127" />
				</g>
				<path
					d="M 0,96 H 64 A 16,16 0 0,0 64,64 H 48 A 16,16 0 0,1 48,32 H 86"
					fill="none"
					stroke="#fff7f6"
					strokeWidth="16"
					pathLength={1}
					strokeDasharray="1 1"
					strokeDashoffset={1 - draw - erase}
				/>
				<path
					d="M 28,0 H 100 C 118,0 128,10 128,28 V 100 C 128,118 118,128 100,128 H 28 C 10,128 0,118 0,100 V 28 C 0,10 10,0 28,0 Z"
					fill="none"
					stroke="url(#rim)"
					strokeWidth="2"
				/>

				<circle cx="96" cy="32" r={radius * (1 - ramp((erase - 0.94) / 0.06))} fill="#fff7f6" />
				<circle cx="96" cy="32" r={6 * hollow * hollow * (3 - 2 * hollow)} fill="url(#bg)" />
			</g>
		</svg>
	);
}

export function Card() {
	const { fps } = useVideoConfig();
	const t = useCurrentFrame() / fps;
	// Keep a complete mark across the loop seam and on the poster frame.
	const sweep = Math.max(0, Math.min(1, (t - 0.65) / 1.15));
	const drawing = t >= 1.8;
	return (
		<AbsoluteFill
			style={{
				background: '#1f1818',
				color: '#f2e2e0',
				justifyContent: 'center',
				alignItems: 'center',
			}}
		>
			<div
				style={{
					display: 'flex',
					alignItems: 'center',
					gap: 36,
					fontFamily: '"Source Sans 3 Variable"',
					fontSize: 112,
					fontWeight: 600,
					lineHeight: 1,
					whiteSpace: 'nowrap',
				}}
			>
				<Logo seconds={drawing ? (t - 1.8) / 1.55 : 2} erase={drawing ? 0 : sweep * sweep * (3 - 2 * sweep)} />
				DogLog Studio
			</div>
		</AbsoluteFill>
	);
}

registerRoot(() => (
	<Composition id="OpenGraph" component={Card} width={1200} height={630} fps={30} durationInFrames={180} />
));
