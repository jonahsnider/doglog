import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import ChevronsUpDownIcon from 'lucide-react/icons/chevrons-up-down';
import { TextMorph } from '@/components/text-morph';
import { TooltipLabel } from '@/components/tooltip-label';
import { playbackSpeeds, setSpeed } from '@/timeline/timeline';

const styles = stylex.create({
	speed: {
		fontVariantNumeric: 'tabular-nums',
	},
});

/** The speed's button, which phones in landscape have in the timeline options instead */
export function SpeedMenu({ speed, onOpenChange }: { speed: number; onOpenChange: (open: boolean) => void }) {
	return (
		<Tooltip content={<TooltipLabel label="Playback speed" shortcut={['[', ']']} />}>
			<DropdownMenu
				// A ghost button like its neighbors, since it's rarely used and a bordered select stands out
				button={{
					label: 'Playback speed',
					variant: 'ghost',
					className: 'capture-hidden',
					endContent: <Icon icon={ChevronsUpDownIcon} size="sm" />,
					// Just the number, so it rolls by place value instead of morphing as a word
					children: (
						<span {...stylex.props(styles.speed)}>
							<TextMorph as="span">{speed}</TextMorph>x
						</span>
					),
				}}
				hasChevron={false}
				placement="above"
				onOpenChange={onOpenChange}
			>
				<DropdownMenuRadioGroup
					label="Playback speed"
					value={String(speed)}
					onChange={(value) => setSpeed(Number(value))}
				>
					{playbackSpeeds.map((value) => (
						<DropdownMenuRadioItem key={value} value={String(value)} label={`${value}x`} />
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenu>
		</Tooltip>
	);
}
