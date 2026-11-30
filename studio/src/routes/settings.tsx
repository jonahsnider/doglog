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
import { studioCommit } from '@/lib/build-info';
import { getRobotHost } from '@/robot-target';
import { useAnonymousName } from '@/sharing/identity';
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
import { useUpdate } from '@/updater';
import { RobotProjectsSetting } from '@/widgets/robot/robot-projects-setting';
import { useRobotProjectDrop } from '@/widgets/robot/use-robot-project-drop';

export const Route = createFileRoute('/settings')({
	component: Settings,
});

const styles = stylex.create({
	dropTarget: { display: 'contents' },
});

function Settings() {
	const {
		name,
		robotTarget,
		reduceLiveBandwidth,
		mediaControls,
		naturalScrolling,
		reduceMotion,
		reduceTransparency,
		highContrast,
	} = useSettings();
	const hasCloudAccount = useSelector(cloudAccountStore, (account) => account !== null);
	const anonymousName = useAnonymousName();
	const teamNumber = useSelector(teamDefaultsStore, (defaults) => defaults?.teamNumber ?? null);
	const robotHost = getRobotHost(useRobotTarget());
	const robotTargetInvalid = robotTarget.trim() !== '' && robotHost === undefined;
	// Folders dropped anywhere on Settings are added as robot projects, instead of opening logs in them
	const projectDrop = useRobotProjectDrop();
	let robotTargetDescription = 'Team number or IP address of the robot';
	if (robotHost !== undefined && teamNumber !== null) {
		robotTargetDescription =
			robotTarget.trim() === ''
				? `Connect uses ${robotHost}, from your team’s default team number`
				: `Connect uses ${robotHost}. Clear to use your team’s default, ${teamNumber}.`;
	} else if (robotHost !== undefined) {
		robotTargetDescription = `Connect uses ${robotHost}`;
	}

	return (
		<div {...projectDrop.dropProps} {...stylex.props(styles.dropTarget)}>
			<UtilityPage
				title="Settings"
				actions={<Button label="About DogLog Studio" onClick={() => aboutDialogOpen.set(true)} />}
			>
				<VStack gap={8}>
					<UtilityPageSection title="Appearance">
						<AppearanceSettings />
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

					<Divider />

					<UtilityPageSection title="Robot">
						<TextInput
							label="Robot connection"
							description={robotTargetDescription}
							value={robotTarget}
							onChange={(value) => updateSettings({ robotTarget: value })}
							placeholder={teamNumber === null ? '581 or 10.5.81.2' : String(teamNumber)}
							hasClear={teamNumber !== null}
							autoComplete="off"
							hasSpellCheck={false}
							status={
								robotTargetInvalid ? { type: 'error', message: 'Enter a team number or an IP address' } : undefined
							}
						/>
						<Switch
							label="Reduce live bandwidth"
							description="Keep dashboard entries responsive and sample other entries about every 2 seconds. Live recordings may miss changes."
							value={reduceLiveBandwidth}
							onChange={(checked) => updateSettings({ reduceLiveBandwidth: checked })}
						/>
					</UtilityPageSection>

					<Divider />

					<UtilityPageSection
						title="Robot projects"
						description={<>Show your robot&apos;s 3D models in visualizations by adding its project folder</>}
					>
						<RobotProjectsSetting dragging={projectDrop.dragging} />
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
						<CliField />
					</UtilityPageSection>

					<Divider />

					<VStack gap={1}>
						<Text type="supporting" color="secondary">
							DogLog Studio {STUDIO_VERSION}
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

const releaseChannelOptions = {
	stable: { label: 'Stable' },
	nightly: { label: 'Nightly', description: 'Daily builds when there are changes. May be unstable.' },
	dev: { label: 'Dev', description: 'Builds from the latest code. May be unstable.' },
};

function ReleaseChannelField() {
	const { releaseChannel } = useSettings();
	const channel = releaseChannel ?? installedReleaseChannel;
	const installing = useUpdate()?.installing ?? false;

	return (
		<RadioList
			label="Release channel"
			value={channel}
			isDisabled={installing}
			disabledMessage="Wait for the current update to finish."
			onChange={(value) => {
				const selected = releaseChannels.find((choice) => choice === value);
				if (selected !== undefined) {
					updateSettings({ releaseChannel: selected });
				}
			}}
		>
			{releaseChannels.map((value) => (
				<RadioListItem key={value} value={value} align="first-line" {...releaseChannelOptions[value]} />
			))}
		</RadioList>
	);
}
