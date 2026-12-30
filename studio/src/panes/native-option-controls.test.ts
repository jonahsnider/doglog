import { expect, test, vi } from 'vite-plus/test';
import type { NativeOptionsInput } from '@/panes/native-option-types';
import { nativeOptionSections } from '@/panes/native-option-controls';
import { allWidgetTypes, getWidgetType } from '@/widgets/registry';
import type { WidgetType } from '@/widgets/widget-type';

function open(
	id: string,
	options: Record<string, string> = {},
	{
		device,
		...input
	}: Partial<Omit<NativeOptionsInput, 'device'>> & { device?: Partial<NativeOptionsInput['device']> } = {},
) {
	const setOption = vi.fn<NativeOptionsInput['setOption']>();
	const close = vi.fn<() => void>();
	const sections = nativeOptionSections({
		paneId: 'pane',
		type: getWidgetType(id)!,
		widget: { type: id, config: { bindings: [], options } },
		bindings: [],
		mobile: true,
		disabled: false,
		setOption,
		...input,
		device: {
			robots: [],
			cameras: [],
			logCameras: [],
			hasSource: true,
			muted: true,
			videoKind: undefined,
			setVideoKind: vi.fn<(kind: string) => void>(),
			close,
			...device,
		},
	});
	const controls = sections.flatMap((section) => section.controls);
	const control = (name: string) => controls.find((other) => other.id === name)!;
	return { controls, control, setOption, close };
}

/** The options users change in the widget options. Others are changed in the widget, ex. a field's robots. */
const listedOptions = (type: WidgetType) =>
	(type.options ?? [])
		.filter((option) => 'choices' in option || option.format !== 'custom' || option.control !== undefined)
		.map(({ id }) => id);

test.each(allWidgetTypes.filter(({ id }) => id !== 'video'))('$name has a native control for each option', (type) => {
	expect(open(type.id).controls.map(({ id }) => id)).toEqual(listedOptions(type));
});

test('Auto shows what it infers from earlier options and unsets the option when picked', () => {
	const { control, setOption } = open('field', { coordinates: 'center' });
	expect(control('orientation')).toMatchObject({
		value: '',
		choices: [{ id: '', label: 'Auto (Red top)' }, { id: 'blue-left' }, {}, {}, {}],
	});
	control('orientation').set?.('');
	control('orientation').set?.('blue-left');
	expect(setOption.mock.calls).toEqual([
		['orientation', undefined],
		['orientation', 'blue-left'],
	]);
	expect(() => control('orientation').set?.('sideways')).toThrow('Invalid option');
	expect(setOption).toHaveBeenCalledTimes(2);
});

test('typed values are checked against the option and saved as dashboards store them', () => {
	const { control, setOption } = open('leds', { serpentine: 'on' });
	expect(control('columns')).toMatchObject({ value: 10, schema: { type: 'integer', minimum: 1 } });
	expect(control('serpentine')).toMatchObject({ value: true, schema: { type: 'boolean' } });
	expect(control('columns').set?.(0)).toBe('Enter a whole number, 1 or more.');
	expect(control('columns').set?.(2.5)).toBe('Enter a whole number, 1 or more.');
	expect(setOption).not.toHaveBeenCalled();
	control('columns').set?.(16);
	control('serpentine').set?.(false);
	expect(setOption.mock.calls).toEqual([
		['columns', '16'],
		['serpentine', 'off'],
	]);
	expect(open('field').control('fov').set?.(91)).toBe('Enter a whole number from 30 to 90.');
});

test('a locked dashboard shows its values without letting them change', () => {
	const { controls } = open('field', { view: '3d' }, { disabled: true });
	expect(controls.length).toBeGreaterThan(0);
	expect(new Set(controls.map(({ readOnly }) => readOnly))).toEqual(new Set([true]));
	expect(new Set(controls.map(({ set }) => set))).toEqual(new Set([undefined]));
});

test('a robot or camera missing from this device stays picked', () => {
	const robot = open('robot', { robot: 'Comp' }, { device: { robots: [{ name: 'Practice', cloud: true }] } });
	expect(robot.control('robot')).toMatchObject({
		value: 'Comp',
		choices: [{ id: 'swerve-drivebase' }, { id: 'Practice', cloud: true }, { id: 'Comp' }],
	});
	const camera = open('camera', { camera: 'Rear' }, { device: { cameras: ['Front'] } });
	expect(camera.control('camera')).toMatchObject({
		value: 'Rear',
		choices: [{ id: 'Rear', label: 'Rear (unavailable)' }, { id: 'Front' }],
	});
	camera.control('camera').set?.('Front');
	expect(camera.setOption).toHaveBeenCalledExactlyOnceWith('camera', 'Front');
});

test('only a YouTube link replaces the video, and closes the options to sync it', () => {
	const { control, setOption, close } = open('video');
	expect(control('link').set?.('https://example.com')).toBe('That isn’t a YouTube video’s link.');
	expect(setOption).not.toHaveBeenCalled();
	expect(control('link').set?.(' https://youtu.be/dQw4w9WgXcQ?t=5 ')).toBeUndefined();
	expect(setOption).toHaveBeenCalledExactlyOnceWith('video', 'https://youtu.be/dQw4w9WgXcQ?t=5');
	expect(close).toHaveBeenCalledOnce();
});

test('sync times and nudges change one side of the sync', () => {
	const { control, setOption } = open('video', { video: 'qual12.mp4', sync: '83=296.5' });
	expect(control('sync:video')).toMatchObject({ value: '4:56.50' });
	expect(control('sync:log').set?.('soon')).toBe('Enter a time, ex. 1:05.5.');
	control('sync:log').set?.('1:30');
	control('nudge').set?.(3);
	expect(setOption.mock.calls).toEqual([
		['sync', '90=296.5'],
		['sync', '83=296.6'],
	]);
});
