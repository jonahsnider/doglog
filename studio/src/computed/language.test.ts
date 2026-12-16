import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { parseUnit } from '@team581/log-formula';
import { expect, test } from 'vite-plus/test';
import { formulaLanguage } from '@/computed/language';
import { unitHelp } from '@/computed/unit-help';
import { DataSet } from '@/data/data-set';
import { createSamples } from '@/data/samples';

function complete(marked: string) {
	const data = new DataSet(() => {});
	data.addEntry('/Arm/Position', 'double', createSamples('number'), { unit: 'm' });
	data.publish();
	const pos = marked.indexOf('|');
	const state = EditorState.create({
		doc: marked.replace('|', ''),
		extensions: formulaLanguage({ entries: () => data.entries, data: () => data, time: () => 0 }),
	});
	const [source] = state.languageDataAt<CompletionSource>('autocomplete', pos);
	return source!(new CompletionContext(state, pos, true));
}

test('output suggestions prefer units of the result and leave membership lists alone', async () => {
	const result = await complete('Arm.Speed[|] = derivative(Arm.Position)');
	const boost = (symbol: string) => result!.options.find((option) => option.apply === symbol)!.boost!;
	expect(boost('ft/s')).toBeGreaterThan(boost('ft'));
	const list = await complete('Arm.Test = Arm.Position in [|]');
	expect(list!.options.some((option) => option.label === 'Arm.Position')).toBe(true);
});

test('completing one factor leaves the numerator intact', async () => {
	const text = 'Arm.Speed = 1[ft/se|c]';
	const result = await complete(text);
	expect(text.replace('|', '').slice(result!.from, result!.to)).toBe('sec');
});

test('an unfinished call can still refer to an earlier definition', async () => {
	const result = await complete('height = Arm.Position * 2\nArm.Target = max(hei|');
	expect(result!.options.find((option) => option.label === 'height')?.detail).toBe('m');
});

test('unit help normalizes compound aliases and accounts for offsets', () => {
	expect(unitHelp(parseUnit('feet per second')!)).toMatchObject({ kind: 'Speed', conversion: '1 ft/s = 0.3048 m/s' });
	expect(unitHelp(parseUnit('celsius')!).conversion).toBe('0 °C = 273.15 K');
	expect(unitHelp(parseUnit('rpm')!).kind).toBe('Angular velocity');
});
