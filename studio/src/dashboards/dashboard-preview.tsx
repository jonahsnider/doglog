import { Icon } from '@astryxdesign/core/Icon';
import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import * as stylex from '@stylexjs/stylex';
import { RouterLink } from '@/components/router-link';
import type { PaneNode } from '@doglog/dashboards/panes/layout';
import { childSizes } from '@doglog/dashboards/panes/split-sizes';
import { findWidgetType, useWidgetTypes } from '@/widgets/registry';

const styles = stylex.create({
	preview: {
		position: 'relative',
		display: 'flex',
		width: '12rem',
		aspectRatio: '16 / 9',
		borderRadius: radiusVars['--radius-inner'],
	},
	pane: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		width: '100%',
		height: '100%',
		borderRadius: radiusVars['--radius-inner'],
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		backgroundColor: colorVars['--color-background-muted'],
		color: colorVars['--color-icon-secondary'],
	},

	split: {
		display: 'flex',
		gap: spacingVars['--spacing-1'],
		width: '100%',
		height: '100%',
	},
	column: { flexDirection: 'column' },
	// Basis 0 so each child's share of the space matches its size
	child: (size: number) => ({
		display: 'flex',
		flex: `${size} 1 0`,
		minWidth: 0,
		minHeight: 0,
	}),
});

/** A link to the dashboard showing its pane layout and widget icons */
export function DashboardPreview({
	href,
	name,
	layout,
	previousLayout,
	onOpen,
}: {
	href: string;
	name: string;
	layout: PaneNode;
	previousLayout?: PaneNode;
	onOpen: () => void;
}) {
	return (
		<RouterLink
			href={href}
			aria-label={`Open ${name}`}
			onClick={onOpen}
			{...focusOutlineProps.focusVisible(styles.preview)}
		>
			{previousLayout && (
				<div data-previous-layout="" aria-hidden="true">
					<PreviewNode node={previousLayout} />
				</div>
			)}
			<PreviewNode node={layout} />
		</RouterLink>
	);
}

/** The pane layout and widget icons of `node`, filling its parent */
function PreviewNode({ node }: { node: PaneNode }) {
	const widgetTypes = useWidgetTypes();
	if (node.kind === 'pane') {
		const WidgetIcon = node.widget === undefined ? undefined : findWidgetType(widgetTypes, node.widget.type)?.icon;
		return <div {...stylex.props(styles.pane)}>{WidgetIcon && <Icon icon={WidgetIcon} size="sm" />}</div>;
	}

	const sizes = childSizes(node);
	return (
		<div {...stylex.props(styles.split, node.direction === 'column' && styles.column)}>
			{node.children.map((child, index) => (
				<div key={child.id} {...stylex.props(styles.child(sizes[index]!))}>
					<PreviewNode node={child} />
				</div>
			))}
		</div>
	);
}
