import { formatValue } from '@/data/format-value';
import type { Samples } from '@/data/samples';

/** What an entry's numbers look like in the unit they're shown in, over the first `length` samples */
type Summary = {
	conversion: string | undefined;
	rewrites: number;
	length: number;
	min: number;
	max: number;
	places: number;
};

const summaries = new WeakMap<Samples, Summary>();

/** Below this, numbers are shown in scientific notation instead of with a long run of zeros */
const minFixed = 1e-6;

/** The most decimal places worth showing for numbers up to `peak`, two or enough for three significant digits */
function maxPlaces(peak: number): number {
	// Negative until the entry has a finite number
	return peak > 0 ? Math.max(2, 2 - Math.floor(Math.log10(peak))) : 2;
}

/** Decimal places in the usual display of `value`, or infinity when it's in scientific notation */
function placesIn(value: number): number {
	const text = formatValue(value);
	return text.includes('e-') ? Infinity : (text.split('.')[1]?.length ?? 0);
}

/** Covers the whole entry, not only the samples up to the cursor, so a moment looks the same however it's reached */
function summarize(samples: Samples, convert: (value: number) => number, conversion: string | undefined): Summary {
	let summary = summaries.get(samples);
	if (!summary || summary.conversion !== conversion || summary.rewrites !== samples.rewrites) {
		summary = { conversion, rewrites: samples.rewrites, length: 0, min: Infinity, max: -Infinity, places: 0 };
		summaries.set(samples, summary);
	}
	const start = summary.length;
	for (let i = start; i < samples.length; i++) {
		const value = convert(Number(samples.value(i)));
		if (Number.isFinite(value)) {
			summary.min = Math.min(summary.min, value);
			summary.max = Math.max(summary.max, value);
		}
	}
	// The limit only falls as samples are added, so reaching it once is enough
	const limit = maxPlaces(Math.max(-summary.min, summary.max));
	for (let i = start; i < samples.length && summary.places < limit; i++) {
		const value = convert(Number(samples.value(i)));
		// Formatting is slow, skip numbers that already fit
		if (Number.isFinite(value) && !Number.isInteger(value * 10 ** summary.places)) {
			summary.places = Math.max(summary.places, Math.min(limit, placesIn(value)));
		}
	}
	summary.places = Math.min(summary.places, limit);
	summary.length = samples.length;
	return summary;
}

/** `value` without a sign for numbers that round to zero, ex. `0.00` instead of `-0.00` */
function toPlaces(value: number, places: number): string {
	const text = value.toFixed(places);
	return Number(text) === 0 ? text.replace('-', '') : text;
}

export type NumberText = {
	/** Without the sign when `signed` is set */
	text: string;
	negative: boolean;
	/** The entry is shown both with and without a minus sign, so its digits need to stay put when the sign changes */
	signed: boolean;
};

/** The number at `index`, with the same decimal places as the rest of its entry. `conversion` identifies what `convert` does. */
export function numberText(
	samples: Samples,
	index: number,
	convert: (value: number) => number,
	conversion: string | undefined,
): NumberText {
	const value = convert(Number(samples.value(index)));
	const { min, max, places } = summarize(samples, convert, conversion);
	const fixed = Math.max(-min, max) >= minFixed || (min === 0 && max === 0);
	const format = (number: number) => (fixed ? toPlaces(number, places) : formatValue(number));
	const text = format(value);
	const negative = text.startsWith('-');
	const signed = format(min).startsWith('-') && !format(max).startsWith('-');
	return { text: signed && negative ? text.slice(1) : text, negative, signed };
}
