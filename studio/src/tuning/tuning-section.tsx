import { useCollapsible } from '@astryxdesign/core/Collapsible';
import { Icon } from '@astryxdesign/core/Icon';
import { stack } from '@astryxdesign/core/Layout';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { Text } from '@astryxdesign/core/Text';
import {
	colorVars,
	durationVars,
	easeVars,
	fontWeightVars,
	spacingVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { tunableStyles } from '@/tuning/tunable-styles';

const styles = stylex.create({
	heading: {
		position: 'sticky',
		top: 0,
		zIndex: 1,
		margin: 0,
		paddingTop: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-1-5'],
		backgroundColor: colorVars['--color-background-surface'],
		fontFamily: typographyVars['--font-family-heading'],
	},
	toggle: {
		flex: 1,
		minWidth: 0,
		minHeight: '2rem',
		textAlign: 'start',
		font: 'inherit',
		color: 'inherit',
	},
	motion: {
		transitionDuration: `calc(${durationVars['--duration-fast-max']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-move'],
	},
	chevron: { transitionProperty: 'transform' },
	open: { transform: 'rotate(90deg)' },
	region: { display: 'grid', gridTemplateRows: '1fr', transitionProperty: 'grid-template-rows, visibility' },
	collapsed: { gridTemplateRows: '0fr', visibility: 'hidden' },
	clip: { minHeight: 0, overflow: 'clip' },
	path: { minWidth: 0 },
	name: { flexShrink: 0, maxWidth: '100%' },
	parents: {
		fontWeight: fontWeightVars['--font-weight-medium'],
		color: colorVars['--color-text-secondary'],
	},
});

export function TuningSection({
	table,
	title,
	actions,
	children,
}: {
	table: string;
	title?: string;
	actions?: ReactNode;
	children: ReactNode;
}) {
	const { isOpen, triggerProps, regionProps } = useCollapsible({ isCollapsible: true });
	if (table === '') {
		return <section>{children}</section>;
	}
	const segments = table.split('/');
	return (
		<section data-tuning-group="">
			<Text
				as="h3"
				type="large"
				weight="semibold"
				xstyle={[stack({ direction: 'horizontal', crossAlign: 'center', gap: 2 }), styles.heading]}
			>
				<button
					type="button"
					{...triggerProps}
					title={title ?? table}
					{...stylex.props(stack({ direction: 'horizontal', crossAlign: 'center', gap: 1 }), styles.toggle)}
				>
					<Icon
						icon={ChevronRightIcon}
						xstyle={[styles.motion, styles.chevron, isOpen && styles.open]}
						size="sm"
						color="secondary"
					/>
					<span {...stylex.props(stack({ direction: 'horizontal', gap: 1 }), styles.path)}>
						{segments.length > 1 && (
							<span {...stylex.props(styles.parents, tunableStyles.truncate)}>{segments.slice(0, -1).join(' / ')}</span>
						)}
						<span {...stylex.props(styles.name, tunableStyles.truncate)}>
							{segments.length > 1 && <span {...stylex.props(styles.parents)}>{'/ '}</span>}
							{segments.at(-1)}
						</span>
					</span>
				</button>
				{actions}
			</Text>
			<div
				{...regionProps}
				inert={!isOpen}
				{...stylex.props(styles.motion, styles.region, !isOpen && styles.collapsed)}
			>
				<div {...stylex.props(styles.clip)}>{children}</div>
			</div>
		</section>
	);
}
