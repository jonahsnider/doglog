import * as z from 'zod';
import { inferredOption, optionValues, pickedOption } from '@doglog/dashboards/widgets/options';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';
import { storedOptionSchema } from '@doglog/dashboards/widgets/widget-info';
import type { NativeChoice, NativeControl, NativeOptionsInput, NativeSection } from '@/panes/native-option-types';
import { auto, type ChoiceOption, choicesWithAuto } from '@/panes/option-choices';
import { cameraControl } from '@/widgets/camera/native-options';
import { CameraOptionControl } from '@/widgets/camera/options';
import { FieldOfView } from '@/widgets/field/field-of-view';
import { videoSections } from '@/widgets/video/native-options';
import type { WidgetOption } from '@/widgets/widget-type';

function rangeHint({ type, minimum = -Infinity, maximum = Infinity }: z.core.JSONSchema.BaseSchema): string {
	const number = type === 'integer' ? 'a whole number' : 'a number';
	return maximum >= Number.MAX_SAFE_INTEGER
		? `Enter ${number}, ${minimum} or more.`
		: `Enter ${number} from ${minimum} to ${maximum}.`;
}

/** A control for an option's typed value. Dashboards save it as a string, see `numberOption()` and `booleanOptions()`. */
function valueControl({ option, value, setOption }: OptionInput, slider?: { unit: string }): NativeControl {
	const schema: z.ZodType<boolean | number | string, string> = option.schema;
	const json = z.toJSONSchema(schema);
	return {
		id: option.id,
		label: option.label,
		kind: 'value',
		schema: json,
		...(slider && { slider }),
		value: schema.parse(value),
		set(next) {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Encoding validates it
			const saved = schema.safeEncode(next as boolean | number | string);
			if (!saved.success) {
				return json.type === 'string' ? 'Enter a different value.' : rangeHint(json);
			}
			setOption(option.id, saved.data);
			return undefined;
		},
	};
}

type OptionInput = {
	option: WidgetOption;
	value: string;
	setOption: NativeOptionsInput['setOption'];
};

function choiceControl(
	option: ChoiceOption,
	inferred: string | undefined,
	{ widget, setOption }: NativeOptionsInput,
): NativeControl {
	const picked = pickedOption(widget, option);
	return {
		id: option.id,
		label: option.label,
		kind: 'choice',
		value: picked ?? (inferred === undefined ? option.default : auto),
		choices: choicesWithAuto(option, inferred, picked),
		set(id) {
			setOption(option.id, id === auto ? undefined : storedOptionSchema(option).parse(id));
			return undefined;
		},
	};
}

/** The widget's robot, from the team's Cloud robots. Robot projects can't be added in the native apps. */
function robotControl(option: ChoiceOption, value: string, { device, setOption }: NativeOptionsInput): NativeControl {
	const choices: NativeChoice[] = [
		...option.choices,
		...device.robots.map(({ name, cloud }) => ({ id: name, label: name, cloud })),
	];
	if (!choices.some(({ id }) => id === value)) {
		choices.push({ id: value, label: value });
	}
	return {
		id: option.id,
		label: option.label,
		kind: 'choice',
		value,
		choices,
		set(id) {
			const robot = storedOptionSchema(option).parse(id);
			option.menu?.onPick?.(robot);
			setOption(option.id, robot === option.default ? undefined : robot);
			return undefined;
		},
	};
}

function optionControl(option: WidgetOption, input: NativeOptionsInput, values: OptionValues): NativeControl[] {
	const { bindings, mobile, device, setOption } = input;
	const value = values[option.id] ?? option.default;
	if (option.control === CameraOptionControl) {
		return [cameraControl({ ...option, value }, device.cameras, (name) => setOption(option.id, name))];
	}
	if (option.control === FieldOfView) {
		return [valueControl({ option, value, setOption }, { unit: '°' })];
	}
	if ('choices' in option) {
		if (option.menu) {
			return [robotControl(option, value, input)];
		}
		const inferred = inferredOption(option, bindings, values, mobile);
		return option.schema instanceof z.ZodCodec && inferred === undefined
			? [valueControl({ option, value, setOption })]
			: [choiceControl(option, inferred, input)];
	}
	return option.format === 'custom' ? [] : [valueControl({ option, value, setOption })];
}

/** The controls for a widget's options, the same ones the web's Widget options popover has */
export function nativeOptionSections(input: NativeOptionsInput): NativeSection[] {
	const { type, widget, bindings, mobile, disabled } = input;
	const values = optionValues(type, widget, bindings, mobile);
	const sections =
		type.id === 'video'
			? videoSections(input, values)
			: [{ controls: (type.options ?? []).flatMap((option) => optionControl(option, input, values)) }];
	return disabled
		? sections.map((section) => ({
				...section,
				controls: section.controls.map((control) => ({ ...control, readOnly: true, set: undefined })),
			}))
		: sections;
}
