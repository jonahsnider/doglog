import type { LucideProps } from 'lucide-react/types';

/**
 * An icon component that draws an SF Symbol's outline, which the iOS app uses in place of each Lucide icon, see
 * `scripts/sf-symbols.ts`. It takes the same props, filling in the color instead of stroking it, so stroke widths do
 * nothing.
 */
export function sfSymbol(name: string, viewBox: string, d: string) {
	function SfSymbol({
		size = 24,
		width = size,
		height = size,
		color = 'currentColor',
		className,
		children,
		...rest
	}: LucideProps) {
		// Decorative like Lucide's, unless it's labeled
		const labeled = ['aria-label', 'aria-labelledby', 'title', 'role'].some((prop) => prop in rest);
		return (
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width={width}
				height={height}
				viewBox={viewBox}
				fill={color}
				className={className === undefined ? 'lucide' : `lucide ${className}`}
				aria-hidden={labeled ? undefined : true}
				{...rest}
			>
				<path d={d} />
				{children}
			</svg>
		);
	}
	SfSymbol.displayName = name;
	return SfSymbol;
}
