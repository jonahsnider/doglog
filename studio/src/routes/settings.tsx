import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { createFileRoute } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import * as stylex from '@stylexjs/stylex';
import { cloudAccountStore, teamDefaultsStore } from '@/cloud/session';
import { aboutDialogOpen } from '@/components/about-dialog-handle';
import { CliField } from '@/components/cli-field';
import { UtilityPage, UtilityPageSection } from '@/components/utility-page';
import { IosSettings } from '@/ios/settings';
import { useMobileLayout } from '@/lib/mobile-layout';
import { studioCommit } from '@/lib/build-info';
import { getRobotHost } from '@/robot-target';
import { useAnonymousName } from '@/sharing/identity';
import { SimulatorSettingsFields } from '@/simulator/simulator-settings';
import {
	hasFrostedFrame,
	installedReleaseChannel,
	releaseChannels,
	reportsNaturalScrolling,
	updateSettings,
	useRobotTarget,
	useSettings,
} from '@/settings';
import { AppearanceSettings, VisualizationPaletteSetting } from '@/theme/appearance-settings';
import { isUpdateBusy, useUpdate } from '@/updater';
import { UnitSettings } from '@/unit-settings';
import { RobotProjectsSetting } from '@/widgets/robot/robot-projects-setting';
import { useRobotProjectDrop } from '@/widgets/robot/use-robot-project-drop';

export const Route = createFileRoute('/settings')({
	component: Settings,
});

const styles = stylex.create({
	dropTarget: { display: 'contents' },
	footer: { WebkitUserSelect: 'text', userSelect: 'text' },
});

function useRobotField(robotTarget: string) {
	const teamNumber = useSelector(teamDefaultsStore, (defaults) => defaults?.teamNumber ?? null);
	const robotHost = getRobotHost(useRobotTarget());
	const robotTargetInvalid = robotTarget.trim() !== '' && robotHost === undefined;
	let robotTargetDescription = 'Team number or IP address of the robot';
	if (robotHost !== undefined) {
		robotTargetDescription = `Connect uses ${robotHost}`;
	}

	const placeholder = teamNumber === null ? '581 or 10.5.81.2' : String(teamNumber);
	const error = robotTargetInvalid ? 'Enter a team number or an IP address' : undefined;
	return { placeholder, error, description: robotTargetDescription, hasClear: teamNumber !== null };
}

function RobotConnection() {
	const { robotTarget } = useSettings();
	const robot = useRobotField(robotTarget);
	return (
		<TextInput
			label="Robot connection"
			description={robot.description}
			value={robotTarget}
			onChange={(value) => updateSettings({ robotTarget: value })}
			placeholder={robot.placeholder}
			hasClear={robot.hasClear}
			autoComplete="off"
			hasSpellCheck={false}
			status={robot.error === undefined ? undefined : { type: 'error', message: robot.error }}
		/>
	);
}

function Settings() {
	const mobile = useMobileLayout();
	return STUDIO_IOS && mobile ? <MobileSettings /> : <SettingsPage />;
}

function MobileSettings() {
	const values = useSettings();
	const robot = useRobotField(values.robotTarget);
	const hasCloudAccount = useSelector(cloudAccountStore, (account) => account !== null);
	const anonymousName = useAnonymousName();
	const projectDrop = useRobotProjectDrop();
	return (
		<div {...projectDrop.dropProps} {...stylex.props(styles.dropTarget)}>
			<IosSettings
				dragging={projectDrop.dragging}
				values={values}
				targetPlaceholder={robot.placeholder}
				targetDescription={robot.error ?? robot.description}
				invalidTarget={robot.error !== undefined}
				namePlaceholder={hasCloudAccount ? null : anonymousName}
			/>
		</div>
	);
}

function SettingsPage() {
	const { name, reduceLiveBandwidth, mediaControls, naturalScrolling, reduceMotion, reduceTransparency, highContrast } =
		useSettings();
	const hasCloudAccount = useSelector(cloudAccountStore, (account) => account !== null);
	const anonymousName = useAnonymousName();
	// Folders dropped anywhere on Settings are added as robot projects, instead of opening logs in them
	const projectDrop = useRobotProjectDrop();
	return (
		<div {...(!STUDIO_SYSTEMCORE && projectDrop.dropProps)} {...stylex.props(styles.dropTarget)}>
			<UtilityPage
				title="Settings"
				actions={<Button label="About DogLog Studio" onClick={() => aboutDialogOpen.set(true)} />}
			>
				<VStack gap={8}>
					{/* The iOS app's tab bar has no room for Cloud, so it's here like an account in iOS's Settings */}
					{STUDIO_IOS && (
						<>
							<UtilityPageSection title="Cloud" description="Your account, team, and shared storage">
								<Link href="/cloud">Open Cloud</Link>
							</UtilityPageSection>
							<Divider />
						</>
					)}
					<UtilityPageSection title="Robot">
						{!STUDIO_SYSTEMCORE && <RobotConnection />}
						<Switch
							label="Reduce live bandwidth"
							description="Decrease how often fields update when they aren't on the current dashboard. Reduces bandwidth usage, useful when several devices are connected to the robot."
							value={reduceLiveBandwidth}
							onChange={(checked) => updateSettings({ reduceLiveBandwidth: checked })}
						/>
					</UtilityPageSection>

					<Divider />

					{!STUDIO_SYSTEMCORE && (
						<>
							<UtilityPageSection
								id="simulator"
								title="Simulator"
								description="Controllers and practice matches for driving the simulator from the sidebar."
							>
								<SimulatorSettingsFields />
							</UtilityPageSection>

							<Divider />

							<UtilityPageSection
								title="Robot projects"
								description={
									<Link href="https://doglog.dev/studio/robot-model" isExternalLink type="inherit">
										Learn how to set up a robot model
									</Link>
								}
							>
								<RobotProjectsSetting dragging={projectDrop.dragging} />
							</UtilityPageSection>

							<Divider />
						</>
					)}
					<UtilityPageSection title="Appearance">
						<AppearanceSettings />
					</UtilityPageSection>

					<Divider />

					<UtilityPageSection title="Preferred units">
						<UnitSettings />
					</UtilityPageSection>
					<Divider />
					<UtilityPageSection title="Accessibility">
						<Switch
							label="High contrast"
							description="Always on when your system increases contrast."
							value={highContrast}
							onChange={(checked) => updateSettings({ highContrast: checked })}
						/>
						<VisualizationPaletteSetting />
						<Switch
							label="Reduce motion"
							description="Always on when your system reduces motion."
							value={reduceMotion}
							onChange={(checked) => updateSettings({ reduceMotion: checked })}
						/>
						{hasFrostedFrame && (
							<Switch
								label="Reduce transparency"
								description="Always on when your system reduces transparency."
								value={reduceTransparency}
								onChange={(checked) => updateSettings({ reduceTransparency: checked })}
							/>
						)}
					</UtilityPageSection>

					{!hasCloudAccount && (
						<>
							<Divider />
							<UtilityPageSection title="Sharing">
								<TextInput
									label="Name"
									description="Shown to others in shared dashboards"
									value={name}
									onChange={(value) => updateSettings({ name: value })}
									placeholder={anonymousName}
									autoComplete="name"
								/>
							</UtilityPageSection>
						</>
					)}

					<Divider />

					<UtilityPageSection title="System">
						{STUDIO_DESKTOP && <ReleaseChannelField />}
						<Switch
							label="Media controls"
							description="Play, pause, and seek logs with media keys and the system media controls"
							value={mediaControls}
							onChange={(checked) => updateSettings({ mediaControls: checked })}
						/>
						{!reportsNaturalScrolling && (
							<Switch
								label="Natural scrolling"
								description="Match your trackpad so scrolling the timeline follows your fingers"
								value={naturalScrolling}
								onChange={(checked) => updateSettings({ naturalScrolling: checked })}
							/>
						)}
						{!STUDIO_SYSTEMCORE && <CliField />}
					</UtilityPageSection>

					<Divider />

					<VStack gap={1} xstyle={styles.footer}>
						<Text type="supporting" color="secondary">
							DogLog Studio {STUDIO_VERSION}
							{STUDIO_SYSTEMCORE && ' · Update through the Systemcore package manager.'}
							{studioCommit !== null && (
								<>
									{' '}
									(
									<Code color="inherit" size="inherit">
										{studioCommit}
									</Code>
									)
								</>
							)}
						</Text>
						<Text type="supporting" color="secondary">
							<Link href="https://github.com/jonahsnider/doglog" isExternalLink type="inherit" color="inherit">
								GitHub
							</Link>
						</Text>
						<Text type="supporting" color="secondary">
							By{' '}
							<Link href="https://jonahsnider.com" isExternalLink type="inherit" color="inherit">
								Jonah Snider
							</Link>
						</Text>
					</VStack>
				</VStack>
			</UtilityPage>
		</div>
	);
}

function ReleaseChannelField() {
	const { releaseChannel } = useSettings();
	const channel = releaseChannel ?? installedReleaseChannel;
	const update = useUpdate();
	const busy = update !== undefined && isUpdateBusy(update);

	return (
		<RadioList
			label="Release channel"
			value={channel}
			isDisabled={busy}
			disabledMessage="Wait for the current update to finish."
			onChange={(value) => {
				const selected = releaseChannels.find((choice) => choice === value);
				if (selected !== undefined) {
					updateSettings({ releaseChannel: selected });
				}
			}}
		>
			<RadioListItem value="stable" align="first-line" label="Stable" />
			<RadioListItem value="nightly" align="first-line" description="Daily builds. May be unstable." label="Nightly" />
			<RadioListItem
				value="dev"
				align="first-line"
				description="Builds from the latest code. May be unstable."
				label="Dev"
			/>
		</RadioList>
	);
}
