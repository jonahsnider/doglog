import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { colorVars, radiusVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import FileTextIcon from 'lucide-react/icons/file-text';
import VideoIcon from 'lucide-react/icons/video';
import { runMatchCode, runName, runTime } from '@/sync/format';
import type { Run } from '@/sync/runs';
import { runRowMarker } from '../storage/markers.stylex';

const styles = stylex.create({
	// Lets long names truncate
	label: { minWidth: 0, maxWidth: '100%' },
	badge: {
		display: 'inline-flex',
		alignItems: 'center',
		justifyContent: 'center',
		flexShrink: 0,
		minWidth: 44,
		// Sidebar buttons shrink their icons
		minHeight: 24,
		paddingInline: 4,
		boxSizing: 'border-box',
		borderRadius: radiusVars['--radius-element'],
		fontSize: typeScaleVars['--text-supporting-size'],
		fontWeight: 600,
		fontVariantNumeric: 'tabular-nums',
		backgroundColor: colorVars['--color-neutral'],
		color: colorVars['--color-text-primary'],
	},
	qualification: {
		backgroundColor: colorVars['--color-accent-muted'],
		// Selected rows have the same fill
		boxShadow: {
			default: null,
			[stylex.when.ancestor('[aria-selected="true"]', runRowMarker)]: `inset 0 0 0 1px ${colorVars['--color-accent']}`,
		},
	},
	elimination: { backgroundColor: colorVars['--color-accent'], color: colorVars['--color-on-accent'] },
	fixed: { flexShrink: 0 },
	// Lines up what follows the time in rows with one-digit and two-digit hours
	time: { minWidth: '8ch', flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
});

/** A run's match code, filled by how much the match matters, or an icon for runs outside matches */
export function RunBadge({ run }: { run: Run }) {
	const code = runMatchCode(run);
	return (
		<span
			{...stylex.props(
				styles.badge,
				run.kind === 'qualification' && styles.qualification,
				run.kind === 'elimination' && styles.elimination,
			)}
		>
			{code ?? <Icon icon={run.logs.length === 0 ? VideoIcon : FileTextIcon} size="sm" color="secondary" />}
		</span>
	);
}

/** A run's start time and event, beside its badge. Times line up between matches and other runs. */
export function RunLabel({ run, name }: { run: Run; name?: string | undefined }) {
	const time = runTime(run);
	const title = name ?? time ?? (run.match === undefined ? runName(run) : undefined);
	const details = [name === undefined ? undefined : time, run.event].filter((part) => part !== undefined);
	return (
		<HStack as="span" gap={3} vAlign="center" xstyle={styles.label}>
			{title !== undefined && (
				<Text as="span" type="inherit" weight="medium" maxLines={1} xstyle={title === time && styles.time}>
					{title}
				</Text>
			)}
			{details.map((detail) => (
				<Text
					key={detail}
					as="span"
					type="supporting"
					color="secondary"
					maxLines={1}
					xstyle={detail === time && styles.fixed}
				>
					{detail}
				</Text>
			))}
		</HStack>
	);
}
