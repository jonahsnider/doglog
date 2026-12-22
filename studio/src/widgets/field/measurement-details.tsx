import { ButtonGroup } from '@astryxdesign/core/ButtonGroup';
import { IconButton } from '@astryxdesign/core/IconButton';
import TrashIcon from 'lucide-react/icons/trash-2';
import { CopyButton } from '@/components/copy-field';
import { popupStyles } from '../popup.stylex';
import { colorVars, spacingVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { components, type Mark, meters } from './measurements';
import { type FieldCoordinates, toDegrees } from './geometry';

const styles = stylex.create({
	corner: {
		position: 'absolute',
		insetInlineEnd: spacingVars['--spacing-2'],
		top: spacingVars['--spacing-2'],
		paddingInline: 0,
		paddingBlock: 0,
		display: 'flex',
	},
	actions: { display: 'flex', pointerEvents: 'auto' },
	button: { flexGrow: 1, '--button-focus-offset': '-2px' },
	rail: { borderInlineEndWidth: 1, borderInlineEndStyle: 'solid', borderInlineEndColor: colorVars['--color-border'] },
	detail: {
		paddingInline: spacingVars['--spacing-2'],
		paddingBlock: spacingVars['--spacing-1-5'],
		display: 'grid',
		gridTemplateColumns: 'auto auto',
		columnGap: spacingVars['--spacing-3'],
		rowGap: spacingVars['--spacing-0-5'],
	},
	axis: { color: colorVars['--color-text-secondary'] },
	number: {
		fontFamily: typographyVars['--font-family-code'],
		textAlign: 'end',
		fontVariantNumeric: 'tabular-nums',
		minWidth: '9ch',
	},
});
const signed = (n: number) => (n >= 0.005 ? '+' : '') + meters(Math.abs(n) < 0.005 ? 0 : n);
function Distance({ x, y, z, xy: horizontal, length }: ReturnType<typeof components>) {
	return (
		<div {...stylex.props(styles.detail)}>
			<span>Distance</span>
			<span {...stylex.props(styles.number)}>{meters(length)}</span>
			<span {...stylex.props(styles.axis)}>ΔX</span>
			<span {...stylex.props(styles.number)}>{signed(x)}</span>
			<span {...stylex.props(styles.axis)}>ΔY</span>
			<span {...stylex.props(styles.number)}>{signed(y)}</span>
			{Math.abs(z) >= 0.005 && (
				<>
					<span {...stylex.props(styles.axis)}>ΔZ</span>
					<span {...stylex.props(styles.number)}>{signed(z)}</span>
				</>
			)}
			{meters(horizontal) !== meters(length) && (
				<>
					<span {...stylex.props(styles.axis)}>XY</span>
					<span {...stylex.props(styles.number)}>{meters(horizontal)}</span>
				</>
			)}
		</div>
	);
}

function DeleteButton({ onDelete }: { onDelete: () => void }) {
	return (
		<IconButton
			label="Delete annotation"
			tooltip="Delete annotation (Backspace)"
			variant="ghost"
			xstyle={styles.button}
			icon={<TrashIcon />}
			onClick={onDelete}
		/>
	);
}

export function Details({
	mark,
	coordinates,
	onDelete,
}: {
	mark?: Mark;
	coordinates: FieldCoordinates;
	onDelete?: () => void;
}) {
	const actions = stylex.props(!mark && [popupStyles.popup, styles.corner], styles.actions, mark && styles.rail);
	const controls = { 'data-annotation-control': '', className: `${actions.className} capture-hidden` };
	if (!mark) {
		return onDelete ? (
			<div {...controls}>
				<DeleteButton onDelete={onDelete} />
			</div>
		) : null;
	}
	if (mark.tool === 'angle' && !onDelete) {
		return null;
	}
	const values = components(mark.from, mark.to, coordinates);
	const angle = mark.tool === 'angle';
	const value = angle ? toDegrees(Math.atan2(values.y, values.x)).toFixed(1) : values.length.toFixed(2);
	return (
		<div {...stylex.props(popupStyles.popup, styles.corner)}>
			{onDelete && (
				<div {...controls}>
					<ButtonGroup label="Measurement actions" size="md" orientation={angle ? 'horizontal' : 'vertical'}>
						<CopyButton
							label={mark.tool}
							tooltip={angle ? 'Copy angle in degrees' : 'Copy distance in meters'}
							value={value}
							variant="ghost"
							xstyle={styles.button}
						/>
						<DeleteButton onDelete={onDelete} />
					</ButtonGroup>
				</div>
			)}
			{angle ? (
				<div {...stylex.props(styles.detail)}>
					<span>Angle</span>
					<span {...stylex.props(styles.number)}>{value}°</span>
				</div>
			) : (
				<Distance {...values} />
			)}
		</div>
	);
}
