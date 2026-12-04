import { IconButton } from '@astryxdesign/core/IconButton';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import type { Hotkey } from '@tanstack/react-hotkeys';
import type { LucideIcon } from 'lucide-react/types';
import { use, useId, useRef } from 'react';
import { TooltipLabel } from '@/components/tooltip-label';
import { PaneInteractedContext } from '@/panes/pane-interaction';

/** Pane toolbar icons match the pane title's icon and text, smaller than Astryx's 16px button icons */
export const paneIconSize = 14;

/** A button in a pane's toolbar, with its shortcut in its tooltip */
export function PaneButton({
	label,
	shortcut,
	disabled = false,
	pressed,
	onClick,
	icon: Icon,
}: {
	label: string;
	shortcut?: Hotkey;
	disabled?: boolean;
	/** Makes it a toggle, shown pressed while on */
	pressed?: boolean;
	onClick: () => void;
	icon: LucideIcon;
}) {
	const tooltips = use(PaneInteractedContext);
	const button = useRef<HTMLButtonElement>(null);
	const descriptionId = useId();
	const icon = <Icon size={paneIconSize} aria-hidden />;
	const content = <TooltipLabel label={label} shortcut={shortcut} />;
	// Until the tooltip attaches to the button, it describes the button the same way
	const describedBy = tooltips ? undefined : descriptionId;
	return (
		<>
			{pressed === undefined ? (
				<IconButton
					ref={button}
					label={label}
					icon={icon}
					variant="ghost"
					isDisabled={disabled}
					onClick={onClick}
					aria-describedby={describedBy}
				/>
			) : (
				<ToggleButton
					ref={button}
					label={label}
					icon={icon}
					isIconOnly
					// Unlike IconButton, ToggleButton doesn't take its size from the toolbar
					size="sm"
					isPressed={pressed}
					isDisabled={disabled}
					onPressedChange={onClick}
					aria-describedby={describedBy}
				/>
			)}
			{tooltips ? (
				<Tooltip anchorRef={button} content={content} />
			) : (
				<span id={descriptionId} hidden>
					{content}
				</span>
			)}
		</>
	);
}
