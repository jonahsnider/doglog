import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';

function ledColumns(options: OptionValues) {
	const columns = Number(options['columns']);
	return columns > 0 ? columns : Number(widgetOptions.leds.columns.default);
}

/** Map a buffer index to its physical position, leaving any unused cells at the end of the wiring path. */
export function ledGrid(length: number, options: OptionValues) {
	const columns = Math.min(length, ledColumns(options));
	const rows = Math.ceil(length / columns);
	const vertical = options['order'] === 'column';
	const lineLength = vertical ? rows : columns;
	const right = options['start']?.endsWith('right') === true;
	const bottom = options['start']?.startsWith('lower') === true;
	function position(index: number) {
		const line = Math.floor(index / lineLength);
		const offset = index % lineLength;
		const reverse = options['serpentine'] === 'on' && line % 2 === 1;
		const along = reverse ? lineLength - 1 - offset : offset;
		const x = vertical ? line : along;
		const y = vertical ? along : line;
		return { x: right ? columns - 1 - x : x, y: bottom ? rows - 1 - y : y };
	}
	return { columns, rows, position };
}
