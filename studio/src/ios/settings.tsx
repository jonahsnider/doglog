import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Layout';
import { useLocation, useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { addPluginListener, invoke } from '@tauri-apps/api/core';
import { useEffect } from 'react';
import { aboutDialogOpen } from '@/components/about-dialog-handle';
import { CliField } from '@/components/cli-field';
import { UtilityPage } from '@/components/utility-page';
import { studioCommit } from '@/lib/build-info';
import { reportsNaturalScrolling, updateSettings, type Settings } from '@/settings';
import { SimulatorSettingsFields } from '@/simulator/simulator-settings';
import { AppearanceSettings, VisualizationPaletteSetting } from '@/theme/appearance-settings';
import { colorsTeamNumberStore } from '@/theme/team-colors';
import { UnitSettings } from '@/unit-settings';
import { RobotProjectsSetting } from '@/widgets/robot/robot-projects-setting';
import { defaultThemePreset, themeLabels, themePresetLabels } from '@doglog/dashboards/theme/choices';

const editors = {
	simulator: 'Simulator',
	projects: 'Robot projects',
	appearance: 'Appearance',
	units: 'Preferred units',
	agents: 'Connect agents',
};

type Action = { changes: Partial<Settings> } | { open: keyof typeof editors | 'cloud' | 'about' };

type FormProps = {
	values: Settings;
	targetPlaceholder: string;
	targetDescription: string;
	invalidTarget: boolean;
	namePlaceholder: string | null;
};

export function IosSettings({ dragging, ...form }: FormProps & { dragging: boolean }) {
	const hash = useLocation({ select: (location) => location.hash });
	const router = useRouter();
	if (hash !== 'simulator' && hash !== 'projects' && hash !== 'appearance' && hash !== 'agents' && hash !== 'units') {
		return <SettingsForm {...form} />;
	}
	return (
		<UtilityPage
			title={editors[hash]}
			actions={<Button label="Done" onClick={() => void router.navigate({ to: '/settings' })} />}
		>
			{hash === 'simulator' && (
				<VStack gap={6}>
					<SimulatorSettingsFields />
				</VStack>
			)}
			{hash === 'projects' && <RobotProjectsSetting dragging={dragging} />}
			{hash === 'units' && (
				<VStack gap={6}>
					<UnitSettings />
				</VStack>
			)}
			{hash === 'agents' && <CliField />}
			{hash === 'appearance' && (
				<VStack gap={4}>
					<AppearanceSettings />
					<VisualizationPaletteSetting />
				</VStack>
			)}
		</UtilityPage>
	);
}

function SettingsForm({ values, targetPlaceholder, targetDescription, invalidTarget, namePlaceholder }: FormProps) {
	const router = useRouter();
	const colorsTeam = useSelector(colorsTeamNumberStore);
	useEffect(() => {
		const listener = addPluginListener<Action>('native-ui', 'settingsAction', (action) => {
			if ('changes' in action) {
				updateSettings(action.changes);
			} else if (action.open === 'cloud') {
				void router.navigate({ to: '/cloud' });
			} else if (action.open === 'about') {
				aboutDialogOpen.set(true);
			} else {
				void router.navigate({ to: '/settings', hash: action.open });
			}
		});
		return () => {
			void listener.then((handle) => handle.unregister());
			void invoke('plugin:native-ui|settings', { page: null });
		};
	}, [router]);
	useEffect(() => {
		void invoke('plugin:native-ui|settings', {
			page: {
				values,
				targetPlaceholder,
				targetDescription,
				invalidTarget,
				namePlaceholder,
				showScrolling: !reportsNaturalScrolling,
				appearance: `${themeLabels[values.theme]} · ${themePresetLabels[values.themePreset ?? defaultThemePreset](colorsTeam)}`,
				version: `DogLog Studio ${STUDIO_VERSION}${studioCommit === null ? '' : ` (${studioCommit})`}`,
			},
		});
	}, [values, targetPlaceholder, targetDescription, invalidTarget, namePlaceholder, colorsTeam]);
	return null;
}
