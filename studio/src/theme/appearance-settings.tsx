import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Field } from '@astryxdesign/core/Field';
import { HStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { SelectableCardGroup } from '@astryxdesign/core/SelectableCardGroup';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import type { ReactNode } from 'react';
import { updateSettings, useSettings } from '@/settings';
import {
	defaultThemePreset,
	themeLabels,
	themePresetLabels,
	themePresets,
	themes,
	type VisualizationPalette,
	visualizationPalettes,
} from '@doglog/dashboards/theme/choices';
import { seriesPaletteColors } from '@/theme/series-palette';
import { colorsTeamNumberStore } from '@/theme/team-colors';
import { defaultCustomColor, themePreviewColors } from '@/theme/theme-color';
import { ThemeModePreview, ThemeSwatch } from '@/theme/theme-preview';

const styles = stylex.create({
	paletteSwatch: {
		display: 'block',
		width: spacingVars['--spacing-3'],
		aspectRatio: '1',
		borderRadius: radiusVars['--radius-full'],
		forcedColorAdjust: 'none',
	},
	colorInput: {
		width: spacingVars['--spacing-12'],
		height: spacingVars['--spacing-8'],
		padding: spacingVars['--spacing-0-5'],
		cursor: 'pointer',
		backgroundColor: colorVars['--color-background-body'],
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border-emphasized'],
		borderRadius: radiusVars['--radius-element'],
	},
	fill: (color: string) => ({ backgroundColor: color }),
	themeCards: {
		display: 'grid',
		gridTemplateColumns: 'repeat(3, 1fr)',
		gap: spacingVars['--spacing-3'],
	},
	presetCards: {
		display: 'grid',
		// Four to a row at the settings page's full width, so the presets take two rows
		gridTemplateColumns: 'repeat(auto-fill, minmax(7.5rem, 1fr))',
		gap: spacingVars['--spacing-2'],
	},
	card: {
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-2'],
		color: {
			default: colorVars['--color-text-secondary'],
			':has(:checked)': colorVars['--color-text-primary'],
		},
		fontSize: typeScaleVars['--text-label-size'],
		textAlign: 'center',
	},
	swatches: {
		display: 'flex',
		justifyContent: 'center',
		gap: spacingVars['--spacing-1'],
		paddingBlock: spacingVars['--spacing-2'],
	},
});

const visualizationPaletteLabels: Record<VisualizationPalette, string> = {
	default: 'Default',
	protan: 'Red–green (protan)',
	deutan: 'Red–green (deutan)',
	tritan: 'Blue–yellow (tritan)',
};
const visualizationPaletteItems = visualizationPalettes.map((value) => ({
	value,
	label: visualizationPaletteLabels[value],
}));

export function AppearanceSettings() {
	const { theme, themeColor, frcColors, highContrast, ...settings } = useSettings();
	const themePreset = settings.themePreset ?? defaultThemePreset;
	const inputs = { themeColor, teamColors: frcColors?.colors ?? null };
	const teamNumber = useSelector(colorsTeamNumberStore);

	return (
		<>
			<SelectableCardGroup
				label="Theme"
				value={theme}
				onChange={(value) => updateSettings({ theme: themes.find((choice) => choice === value) ?? theme })}
				controlXstyle={styles.themeCards}
			>
				{themes.map((value) => (
					<SelectableCard key={value} value={value} label={themeLabels[value]} padding={2} xstyle={styles.card}>
						<ThemeModePreview
							theme={value}
							light={themePreviewColors(themePreset, inputs, false, highContrast)}
							dark={themePreviewColors(themePreset, inputs, true, highContrast)}
						/>
						{themeLabels[value]}
					</SelectableCard>
				))}
			</SelectableCardGroup>

			<SelectableCardGroup
				label="Theme color"
				value={themePreset}
				onChange={(value) =>
					updateSettings({ themePreset: themePresets.find((choice) => choice === value) ?? themePreset })
				}
				controlXstyle={styles.presetCards}
			>
				{themePresets.map((value) => (
					<SelectableCard
						key={value}
						value={value}
						label={themePresetLabels[value](teamNumber)}
						padding={2}
						xstyle={styles.card}
					>
						<span {...stylex.props(styles.swatches)}>
							<ThemeSwatch colors={themePreviewColors(value, inputs, false, highContrast)} />
							<ThemeSwatch colors={themePreviewColors(value, inputs, true, highContrast)} />
						</span>
						{themePresetLabels[value](teamNumber)}
					</SelectableCard>
				))}
			</SelectableCardGroup>

			{themePreset === 'frc-colors' && <FrcColorsStatus />}

			{themePreset === 'custom' && (
				<Field label="Custom color" inputID="theme-color">
					<HStack gap={3} vAlign="center">
						<input
							id="theme-color"
							type="color"
							value={themeColor}
							onChange={(event) => updateSettings({ themeColor: event.currentTarget.value })}
							{...stylex.props(styles.colorInput)}
						/>
						<Code color="secondary">{themeColor}</Code>
						<Button
							label="Reset to default"
							size="sm"
							isDisabled={themeColor === defaultCustomColor}
							onClick={() => updateSettings({ themeColor: defaultCustomColor })}
						/>
					</HStack>
				</Field>
			)}
		</>
	);
}

/** Which team's colors the team preset uses, or why it uses DogLog's */
function FrcColorsStatus() {
	const { frcColors } = useSettings();
	const teamNumber = useSelector(colorsTeamNumberStore);
	const source = (
		<Link href="https://frc-colors.com" isExternalLink type="inherit" color="inherit">
			FRC Colors
		</Link>
	);
	let status: ReactNode;
	if (teamNumber === null) {
		status = 'Enter your team number in Robot connection to use your team’s colors.';
	} else if (frcColors?.teamNumber !== teamNumber) {
		status = `Getting team ${teamNumber}’s colors…`;
	} else if (frcColors.colors === null) {
		status = (
			<>
				Team {teamNumber} doesn’t have colors on {source} yet, so DogLog’s are used.
			</>
		);
	} else {
		status = (
			<>
				Team {teamNumber}’s colors from {source}
			</>
		);
	}
	return (
		<Text type="supporting" color="secondary" role="status">
			{status}
		</Text>
	);
}

export function VisualizationPaletteSetting() {
	const { visualizationPalette } = useSettings();

	return (
		<Selector
			label="Visualization colors"
			options={visualizationPaletteItems}
			value={visualizationPalette}
			onChange={(value) =>
				updateSettings({
					visualizationPalette: visualizationPalettes.find((choice) => choice === value) ?? visualizationPalette,
				})
			}
			renderOption={(option) => <PaletteOption value={option.value} />}
			renderValue={(option) => <PaletteOption value={option.value} />}
			width={320}
		/>
	);
}

/** Selector options are strings, so this finds the palette an option's value names */
function PaletteOption({ value }: { value: string }) {
	const palette = visualizationPalettes.find((choice) => choice === value) ?? 'default';
	return (
		<HStack hAlign="between" vAlign="center" wrap="wrap" gap={2} width="100%">
			{visualizationPaletteLabels[palette]}
			<PaletteSwatches palette={palette} />
		</HStack>
	);
}

function PaletteSwatches({ palette }: { palette: VisualizationPalette }) {
	const colors = seriesPaletteColors[palette].light.map(
		(color, index) => `light-dark(${color}, ${seriesPaletteColors[palette].dark[index]})`,
	);

	return (
		<HStack gap={0.5} aria-hidden="true">
			{colors.map((color) => (
				<span key={color} {...stylex.props(styles.paletteSwatch, styles.fill(color))} />
			))}
		</HStack>
	);
}
