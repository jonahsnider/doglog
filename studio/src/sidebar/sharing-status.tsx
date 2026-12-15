import { durationVars, easeVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { fade, groups } from 'torph';
import { words } from 'torph/plugins/words';
import { TextMorph } from '@/components/text-morph';
import { type LiveSource, useSources } from '@/data/source';
import { useRobotTarget } from '@/settings';
import { useRecentlyConnected, useSharingHost } from '@/sharing/sharing';

const styles = stylex.create({
	// `TextMorph` doesn't animate to or from no text, so the status grows out of nothing
	status: {
		display: 'grid',
		gridTemplateColumns: '1fr',
		minWidth: 0,
		marginInlineStart: 'auto',
		transitionDuration: `calc(${durationVars['--duration-fast-max']} * var(--motion-scale))`,
		transitionProperty: 'grid-template-columns, opacity',
		transitionTimingFunction: easeVars['--ease-move'],
	},
	statusHidden: {
		gridTemplateColumns: '0fr',
		opacity: 0,
	},
	statusClip: {
		minWidth: 0,
		overflow: 'hidden',
	},
	statusText: {
		marginInlineStart: spacingVars['--spacing-2'],
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
});

function sharingStatus(
	host: string | undefined,
	recentlyConnected: boolean,
	live: LiveSource | undefined,
	robotTarget: string,
): string | undefined {
	if (host === undefined) {
		return recentlyConnected ? 'Disconnected' : undefined;
	}
	// The data source above already shows where it's connected
	return live?.host === host ? 'Synced' : `Synced with ${robotTarget}`;
}

/** Where shared dashboards are synced, at the end of the Shared heading */
export function SharingStatus() {
	const host = useSharingHost();
	const recentlyConnected = useRecentlyConnected();
	const robotTarget = useRobotTarget();
	const { live } = useSources();
	const status = sharingStatus(host, recentlyConnected, live, robotTarget);

	// `TextMorph` doesn't animate to or from no text, so the status grows out of nothing. Only "Disconnected" is ever hidden.
	// It's remounted when shown, so it doesn't morph from the hidden "Disconnected", and numbers are off so addresses aren't
	// morphed like decimals.
	return (
		<span
			aria-hidden={status === undefined}
			{...stylex.props(styles.status, status === undefined && styles.statusHidden)}
		>
			<span {...stylex.props(styles.statusClip)}>
				<TextMorph
					key={status === undefined ? 'hidden' : 'shown'}
					as="span"
					plugins={[words(), groups(), fade()]}
					{...stylex.props(styles.statusText)}
				>
					{status ?? 'Disconnected'}
				</TextMorph>
			</span>
		</span>
	);
}
