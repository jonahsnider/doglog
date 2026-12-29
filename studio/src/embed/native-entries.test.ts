import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { setDefinedFormulas, setVisibleData } from '@/data/data-store';
import { entryMetadata } from './native-entries';

test('entries a dashboard computes are left out of the browser but list the widgets that fit them', ({
	onTestFinished,
}) => {
	const data = new DataSet(() => {});
	data.addSample(data.addEntry('/Arm/Speed', 'double'), 0, 1);
	onTestFinished(() => {
		setDefinedFormulas(new Map());
		setVisibleData([]);
	});
	setVisibleData([data]);
	setDefinedFormulas(new Map([['/Fast', { formula: 'Arm.Speed > 2' }]]));
	expect(entryMetadata().map(({ name }) => name)).toEqual(['/Arm/Speed']);
	const fast = entryMetadata(true).find(({ name }) => name === '/Fast');
	expect(fast?.compatible).toContain('graph');
	expect(fast?.compatible).not.toContain('field');
});
