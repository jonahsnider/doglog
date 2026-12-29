import { Icon } from '@astryxdesign/core/Icon';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Spinner } from '@astryxdesign/core/Spinner';
import {
	colorVars,
	fontWeightVars,
	radiusVars,
	shadowVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import CircleAlertIcon from 'lucide-react/icons/circle-alert';
import CircleCheckIcon from 'lucide-react/icons/circle-check';
import InfoIcon from 'lucide-react/icons/info';
import TriangleAlertIcon from 'lucide-react/icons/triangle-alert';
import XIcon from 'lucide-react/icons/x';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toaster, toast } from 'sonner';
import type { ToastOptions, ToastType } from '@/components/toast';
import { TooltipLabel } from '@/components/tooltip-label';
import './toasts.css';

const styles = stylex.create({
	// On the toaster's own element, which it shortens to the front toast's height when they're stacked
	toast: {
		paddingBlock: spacingVars['--spacing-3'],
		paddingInline: spacingVars['--spacing-4'],
		borderRadius: radiusVars['--radius-container'],
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		backgroundColor: colorVars['--color-background-popover'],
		boxShadow: shadowVars['--shadow-med'],
		color: colorVars['--color-text-primary'],
		fontFamily: typographyVars['--font-family-body'],
		fontSize: typeScaleVars['--text-body-size'],
		lineHeight: typeScaleVars['--text-body-leading'],
	},
	card: {
		display: 'grid',
		gridTemplateColumns: 'auto minmax(0, 1fr) auto',
		columnGap: spacingVars['--spacing-2'],
		rowGap: spacingVars['--spacing-0-5'],
	},
	// As tall as a line of the title, so the icon and buttons line up with it
	line: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		height: '1lh',
	},
	end: {
		marginInlineStart: spacingVars['--spacing-1'],
		marginInlineEnd: `calc(${spacingVars['--spacing-2']} * -1)`,
	},
	// Fills the same 16px box as the icons, with the small spinner's 2px stroke on each side
	spinner: { '--spinner-diameter': '12px' },
	progress: { gridColumn: '2 / -1', marginTop: spacingVars['--spacing-1'] },
	title: {
		fontWeight: fontWeightVars['--font-weight-medium'],
		// Progress, ex. a download's percent, doesn't change the toast's width as it counts up
		fontVariantNumeric: 'tabular-nums',
	},
	description: {
		gridColumn: '2 / -1',
		userSelect: 'text',
		color: colorVars['--color-text-secondary'],
	},
	// Long errors, ex. a build's output, are cut off, with Copy for the whole error
	clamped: {
		display: '-webkit-box',
		overflow: 'hidden',
		whiteSpace: 'pre-line',
		WebkitBoxOrient: 'vertical',
		WebkitLineClamp: 4,
	},
});

/** Copies an error toast's whole text, which its description may be cut off from */
function CopyError({ getText }: { getText: () => string }) {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) {
			return undefined;
		}
		const timer = setTimeout(() => setCopied(false), 2000);
		return () => clearTimeout(timer);
	}, [copied]);
	return (
		<Button
			label={copied ? 'Copied' : 'Copy'}
			size="sm"
			onClick={() => {
				void navigator.clipboard.writeText(getText()).then(() => setCopied(true));
			}}
		/>
	);
}

const icons: Record<ToastType, ReactNode> = {
	info: <Icon icon={InfoIcon} size="sm" color="info" />,
	success: <Icon icon={CircleCheckIcon} size="sm" color="success" />,
	warning: <Icon icon={TriangleAlertIcon} size="sm" color="warning" />,
	error: <Icon icon={CircleAlertIcon} size="sm" color="error" />,
	loading: <Spinner size="sm" className={stylex.props(styles.spinner).className} />,
};

/** A toast's contents, styled with Studio's theme */
export function ToastCard({
	id,
	type,
	title,
	description,
	action,
	actionProps,
	progress,
}: ToastOptions & { id: string; type: ToastType }) {
	const titleRef = useRef<HTMLSpanElement>(null);
	const descriptionRef = useRef<HTMLSpanElement>(null);
	const canCopy = type === 'error' && Boolean(description);
	return (
		<div {...stylex.props(styles.card)}>
			<span {...stylex.props(styles.line)}>{icons[type]}</span>
			<span ref={titleRef} {...stylex.props(styles.title)}>
				{title}
			</span>
			<div {...stylex.props(styles.line, styles.end)}>
				{canCopy && (
					<CopyError
						getText={() =>
							[titleRef.current?.textContent, descriptionRef.current?.textContent].filter(Boolean).join('\n')
						}
					/>
				)}
				{action}
				{actionProps && (
					<Tooltip
						content={<TooltipLabel label={actionProps.children} shortcut={actionProps.shortcut} />}
						isEnabled={actionProps.shortcut !== undefined}
					>
						<Button
							label={actionProps.children}
							size="sm"
							onClick={() => {
								// A synchronous update with the same ID cancels Sonner's pending dismissal.
								toast.dismiss(id);
								actionProps.onClick();
							}}
						/>
					</Tooltip>
				)}
				<IconButton
					label="Dismiss"
					icon={<XIcon />}
					variant="ghost"
					size="sm"
					onClick={() => {
						toast.dismiss(id);
					}}
				/>
			</div>
			{description !== undefined && (
				<span ref={descriptionRef} {...stylex.props(styles.description, canCopy && styles.clamped)}>
					{description}
				</span>
			)}
			{progress && (
				<ProgressBar
					label={typeof title === 'string' ? title : 'Progress'}
					isLabelHidden
					value={progress.value}
					max={Math.max(progress.max, 1)}
					xstyle={styles.progress}
				/>
			)}
		</div>
	);
}

/**
 * Astryx's registry of open modals, shared by every copy of it on the page through this global key. Everything outside
 * the latest modal is hidden behind it and inert, so the toasts move into it, like Astryx's own toasts do.
 */
interface ModalOutlets {
	outlets: HTMLDialogElement[];
	outletGroups: WeakMap<HTMLDialogElement, string>;
	/** `entry` when a surface that isn't modal entered the top layer above the toasts */
	listeners: Set<(change: 'outlet' | 'entry') => void>;
}

function modalOutlets(): ModalOutlets {
	const realm = globalThis as typeof globalThis & Record<symbol, ModalOutlets | undefined>;
	// Created here if Astryx hasn't yet, it uses whichever is created first
	return (realm[Symbol.for('@astryxdesign/core/layer/modal-outlet/state/v1')] ??= {
		outlets: [],
		outletGroups: new WeakMap(),
		listeners: new Set(),
	});
}

/** Where `toastManager` shows toasts, rendered once at the root */
export function Toasts({ onReady }: { onReady: () => void }) {
	// A popover in the top layer, so it shows above modals and anything else there
	const [element] = useState(() => {
		const host = document.createElement('div');
		host.popover = 'manual';
		host.dataset['toasts'] = '';
		return host;
	});

	useLayoutEffect(() => {
		const registry = modalOutlets();
		const place = (change: 'outlet' | 'entry' = 'outlet') => {
			const parent = registry.outlets.at(-1) ?? document.body;
			if (element.parentNode === parent && change === 'outlet') {
				return;
			}
			// Moving the host or showing it again blurs what's focused inside it
			const focused = element.contains(document.activeElement) ? document.activeElement : undefined;
			if (element.parentNode === parent) {
				// Leaves and enters the top layer again to get above the surface that entered it
				element.hidePopover();
			} else {
				// Leaving the document hides it
				parent.append(element);
			}
			element.showPopover();
			if (focused instanceof HTMLElement) {
				focused.focus({ preventScroll: true });
			}
		};
		place();
		registry.listeners.add(place);
		return () => {
			registry.listeners.delete(place);
			element.remove();
		};
	}, [element]);

	// The child toaster subscribes in its own effect and doesn't replay earlier notifications.
	useEffect(() => {
		onReady();
	}, [onReady]);

	return createPortal(
		// F6 is the usual shortcut to jump to notifications, the default Alt+T is a Studio shortcut
		<Toaster
			position="bottom-right"
			offset={{ bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
			mobileOffset={{ bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' }}
			hotkey={['F6']}
			duration={5000}
			toastOptions={{ className: stylex.props(styles.toast).className }}
		/>,
		element,
	);
}
