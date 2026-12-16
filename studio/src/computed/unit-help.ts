import { dimensions, parseUnit, sameDimension, type Unit } from '@team581/log-formula';

// Display names for the formula language's symbols. The parser handles aliases and conversions.
const names: Record<string, string> = {
	m: 'meter',
	cm: 'centimeter',
	mm: 'millimeter',
	in: 'inch',
	ft: 'foot',
	kg: 'kilogram',
	g: 'gram',
	lb: 'pound',
	s: 'second',
	ms: 'millisecond',
	us: 'microsecond',
	min: 'minute',
	A: 'ampere',
	mA: 'milliampere',
	K: 'kelvin',
	'°C': 'degree Celsius',
	'°F': 'degree Fahrenheit',
	rad: 'radian',
	deg: 'degree',
	rot: 'rotation',
	V: 'volt',
	mV: 'millivolt',
	N: 'newton',
	J: 'joule',
	W: 'watt',
	Hz: 'hertz',
	rpm: 'revolution per minute',
	rps: 'revolution per second',
};

const measures = Object.entries({
	m: 'Length',
	kg: 'Mass',
	s: 'Time',
	A: 'Current',
	K: 'Temperature',
	rad: 'Angle',
	'm/s': 'Speed',
	'm/s^2': 'Acceleration',
	'rad/s': 'Angular velocity',
	'rad/s^2': 'Angular acceleration',
	'm^2': 'Area',
	'm^3': 'Volume',
	V: 'Voltage',
	N: 'Force',
	J: 'Energy',
	W: 'Power',
	Hz: 'Frequency',
	'1': 'Dimensionless',
}).map(([symbol, kind]) => ({ unit: parseUnit(symbol)!, kind }));

export const suggestedUnits = [
	'm/s',
	'ft/s',
	'm/s^2',
	'rad/s',
	'deg/s',
	'rot/s',
	'rad/s^2',
	'deg/s^2',
	'rot/s^2',
	'ft/s^2',
	'in/s',
	...Object.keys(names),
].map((symbol) => {
	const unit = parseUnit(symbol)!;
	const { kind, name } = unitHelp(unit);
	return { unit, kind, name };
});

function expanded(unit: Unit) {
	const words = (sign: number) =>
		unit.factors
			.filter(([, power]) => power * sign > 0)
			.map(([symbol, power]) => {
				const name = names[symbol]!;
				switch (Math.abs(power)) {
					case 1:
						return name;
					case 2:
						return `${name} squared`;
					case 3:
						return `${name} cubed`;
					default:
						return `${name}^${Math.abs(power)}`;
				}
			})
			.join(' ');
	const denominator = words(-1);
	return denominator ? `${words(1) || '1'} per ${denominator}` : words(1);
}

export function unitHelp(unit: Unit) {
	const base = { length: 'm', mass: 'kg', time: 's', current: 'A', temperature: 'K', angle: 'rad' };
	const factors = dimensions.flatMap((key) =>
		unit.dimension[key] === 0 ? [] : [`${base[key]}^${unit.dimension[key]}`],
	);
	const label = parseUnit(factors.join('*'))?.label ?? '1';
	const kind = measures.find((item) => sameDimension(item.unit, unit))?.kind ?? label;
	const value = unit.offset === 0 ? 1 : 0;
	const converted = value * unit.scale + unit.offset;
	const rounded = Number(converted.toPrecision(7));
	const conversion =
		unit.label === label
			? undefined
			: `${value} ${unit.label || '1'} ${converted === rounded ? '=' : '≈'} ${rounded} ${label}`;
	return { kind, name: expanded(unit), conversion };
}
