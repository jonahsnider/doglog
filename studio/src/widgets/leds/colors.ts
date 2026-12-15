import { colorChannelMax } from '@doglog/dashboards/widgets/leds';
import { colorHex, isHexColor } from '@/data/color';

export function ledColors(type: string, value: unknown): string[] | undefined {
	if (type === 'string[]') {
		return Array.isArray(value) && value.every((color) => isHexColor(color)) ? value : undefined;
	}
	const max = colorChannelMax(type);
	if (max === undefined || type.endsWith('[]') !== Array.isArray(value)) {
		return undefined;
	}
	const colors: string[] = [];
	for (const color of Array.isArray(value) ? value : [value]) {
		const hex = colorHex(color, max);
		if (hex === undefined) {
			return undefined;
		}
		colors.push(hex);
	}
	return colors;
}
