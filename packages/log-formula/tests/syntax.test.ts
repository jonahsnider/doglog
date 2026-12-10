import { expect, test } from 'vite-plus/test';
import { format, parse } from '../src/index.ts';

test('logical words are read as their symbols, which are canonical', () => {
	const words = parse('not `A` < 2 and `B` or `C`');
	const symbols = parse('!(`A` < 2) && `B` || `C`');
	expect(format(words.formula!)).toBe('!(`/A` < 2) && `/B` || `/C`');
	expect(format(symbols.formula!)).toBe(format(words.formula!));
});

test('logical words are reserved', () => {
	expect(parse('and = `A`\nand').errors).toEqual([expect.objectContaining({ code: 'syntax' })]);
});

test('entry paths are written with dots when every segment fits, and backticks otherwise', () => {
	const formula = parse('`Arm/Position` + `Drive/Modules/0/x` + `Velocity` + `Odd Name/X` + Gyro.Yaw[deg]').formula!;
	expect(format(formula)).toBe('Arm.Position + Drive.Modules.0.x + `/Velocity` + `/Odd Name/X` + Gyro.Yaw[deg]');
});

test('true and false are literals, and reserved', () => {
	expect(format(parse('Intake.HasPiece ? Arm.Ready : true').formula!)).toBe('Intake.HasPiece ? Arm.Ready : true');
	expect(parse('true = `A`\ntrue').errors).toEqual([expect.objectContaining({ code: 'syntax' })]);
});
