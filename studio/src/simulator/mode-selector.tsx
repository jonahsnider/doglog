import { Selector } from '@astryxdesign/core/Selector';
import * as stylex from '@stylexjs/stylex';
import { matchesKeyboardEvent } from '@tanstack/react-hotkeys';
import { useRef } from 'react';
import { InlineShortcut } from '@/components/shortcut';
import { setMode } from '@/simulator/connection';
import { modeLabels, modes, type SimulatorView } from '@/simulator/driver-station';

const styles = stylex.create({
	modePicker: { flex: 1, minWidth: 0 },
	modeLabel: { flex: 1 },
});

export function ModeSelector({ view }: { view: SimulatorView }) {
	const rows = useRef<Record<string, HTMLSpanElement | null>>({});
	const keys = { teleop: 'T', auto: 'A', practice: view.version === 2027 ? 'M' : 'P', test: 'U' } as const;
	const options = modes[view.version].map((value) => ({ value, label: modeLabels[view.version][value] }));
	return (
		<div
			{...stylex.props(styles.modePicker)}
			onKeyDownCapture={(event) => {
				// Handle access keys before typeahead can cycle T between Teleop and Test.
				if (!(event.target instanceof HTMLButtonElement) || event.nativeEvent.isComposing) {
					return;
				}
				const option = options.find(({ value }) => matchesKeyboardEvent(event.nativeEvent, keys[value]));
				if (!option) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				if (event.repeat) {
					return;
				}
				if (event.target.ariaExpanded === 'true') {
					// Click the rendered option so the picker closes and restores focus as usual.
					rows.current[option.value]?.click();
				} else if (option.value !== view.mode) {
					setMode(option.value);
				}
			}}
		>
			<Selector
				label="Mode"
				isLabelHidden
				size="sm"
				width="100%"
				value={view.mode}
				options={options}
				renderOption={({ value, label }) => {
					const mode = options.find((option) => option.value === value);
					return (
						<>
							<span
								{...stylex.props(styles.modeLabel)}
								ref={(element) => {
									rows.current[value] = element;
								}}
							>
								{label}
							</span>
							{mode && (
								<span aria-hidden="true">
									<InlineShortcut hotkey={keys[mode.value]} />
								</span>
							)}
						</>
					);
				}}
				onChange={(value) => {
					const mode = options.find((option) => option.value === value);
					if (mode && mode.value !== view.mode) {
						setMode(mode.value);
					}
				}}
			/>
		</div>
	);
}
