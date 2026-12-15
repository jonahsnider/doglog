import { structField } from './struct-fields';

export function isHexColor(value: unknown): value is string {
	return typeof value === 'string' && /^#[\da-f]{6}$/iu.test(value);
}

function channel(color: unknown, name: string, max: number) {
	const value = structField(color, name);
	if (
		typeof value !== 'number' ||
		!Number.isFinite(value) ||
		value < 0 ||
		value > max ||
		(max === 255 && !Number.isInteger(value))
	) {
		return undefined;
	}
	// Match Color.toHexString(), which truncates fractional bytes.
	return Math.trunc((value * 255) / max)
		.toString(16)
		.padStart(2, '0');
}

export function colorHex(color: unknown, max: number) {
	const red = channel(color, 'red', max);
	const green = channel(color, 'green', max);
	const blue = channel(color, 'blue', max);
	if (red === undefined || green === undefined || blue === undefined) {
		return undefined;
	}
	return `#${red}${green}${blue}`;
}
