import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { embedded } from '@/embed/mode';
import { checkOrInstallUpdate, isUpdateBusy, updateLabel, useUpdate } from '@/updater';

const styles = stylex.create({
	screen: {
		minHeight: '100dvh',
		display: 'grid',
		placeItems: 'center',
		paddingTop: `max(${spacingVars['--spacing-4']}, env(safe-area-inset-top))`,
		paddingRight: `max(${spacingVars['--spacing-4']}, env(safe-area-inset-right))`,
		paddingBottom: `max(${spacingVars['--spacing-4']}, env(safe-area-inset-bottom))`,
		paddingLeft: `max(${spacingVars['--spacing-4']}, env(safe-area-inset-left))`,
		backgroundColor: colorVars['--color-background-body'],
	},
	details: {
		borderTopWidth: 1,
		borderTopStyle: 'solid',
		borderTopColor: colorVars['--color-border'],
		paddingTop: spacingVars['--spacing-3'],
	},
	summary: {
		paddingBlock: spacingVars['--spacing-1'],
		color: colorVars['--color-text-secondary'],
	},
	trace: {
		marginTop: spacingVars['--spacing-2'],
		padding: spacingVars['--spacing-3'],
		backgroundColor: colorVars['--color-background-muted'],
		borderRadius: radiusVars['--radius-element'],
		fontSize: typeScaleVars['--text-code-size'],
		whiteSpace: 'pre-wrap',
		overflowWrap: 'anywhere',
		userSelect: 'text',
		WebkitUserSelect: 'text',
	},
});

export function CrashScreen({ error }: { error: unknown }) {
	const update = useUpdate();
	const message = String(error);
	const stack = error instanceof Error ? error.stack : undefined;
	// Some browsers leave the error name and message out of the stack trace.
	const details =
		stack !== undefined && stack.startsWith(message) ? stack : [message, stack].filter(Boolean).join('\n');

	return (
		<main {...stylex.props(styles.screen)}>
			<Card width="100%" maxWidth="34rem" padding={6} elevation="low">
				<VStack gap={4}>
					<VStack gap={2}>
						<Heading level={1}>DogLog Studio ran into an error</Heading>
						<Text as="p" color="secondary">
							{embedded
								? 'Reload Studio to try again.'
								: STUDIO_IOS
									? 'Reload Studio to try again. If the error keeps happening, check the App Store for an update.'
									: 'Reload Studio to try again. If the error keeps happening, check for an update.'}
						</Text>
					</VStack>
					<HStack gap={2} wrap="wrap">
						<Button label="Reload" variant="primary" onClick={() => location.reload()} />
						{/* The App Store updates the iOS app */}
						{!embedded && !STUDIO_IOS && (
							<Button
								label={update ? updateLabel(update) : 'Check for updates'}
								isLoading={update !== undefined && isUpdateBusy(update)}
								clickAction={checkOrInstallUpdate}
							/>
						)}
					</HStack>
					<details {...stylex.props(styles.details)}>
						<summary {...stylex.props(styles.summary)}>Error details</summary>
						<pre {...stylex.props(styles.trace)}>{details}</pre>
					</details>
				</VStack>
			</Card>
		</main>
	);
}
