import {
	colorVars,
	easeVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import { PreviewNode } from '@/dashboards/dashboard-preview';
import { useDashboards } from '@/dashboards/dashboards';
import { duration, reducesMotion } from '@/lib/motion';
import { dashboardName } from '@doglog/dashboards/dashboards/label';

const styles = stylex.create({
	overview: {
		position: 'fixed',
		inset: 0,
		zIndex: 20,
		display: 'flex',
		flexDirection: 'column',
		paddingTop: 'calc(env(safe-area-inset-top) + 56px)',
		paddingBottom: 'env(safe-area-inset-bottom)',
		backgroundColor: colorVars['--color-background-body'],
	},
	cards: {
		display: 'flex',
		flex: 1,
		alignItems: 'center',
		gap: spacingVars['--spacing-4'],
		paddingInline: '10vw',
		overflowX: 'auto',
		scrollSnapType: 'x mandatory',
		scrollbarWidth: 'none',
	},
	card: {
		display: 'flex',
		flexDirection: 'column',
		flexShrink: 0,
		gap: spacingVars['--spacing-2'],
		width: '80vw',
		padding: 0,
		borderStyle: 'none',
		backgroundColor: 'transparent',
		color: colorVars['--color-text-primary'],
		scrollSnapAlign: 'center',
	},
	cardFrame: {
		display: 'flex',
		padding: spacingVars['--spacing-2'],
		borderWidth: 2,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: 28,
		backgroundColor: colorVars['--color-background-surface'],
	},
	currentFrame: {
		borderColor: colorVars['--color-text-primary'],
		backgroundColor: 'transparent',
	},
	cardName: {
		overflow: 'hidden',
		fontFamily: typographyVars['--font-family-heading'],
		fontSize: typeScaleVars['--text-label-size'],
		fontWeight: fontWeightVars['--font-weight-semibold'],
		textAlign: 'center',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	dots: {
		display: 'flex',
		justifyContent: 'center',
		gap: spacingVars['--spacing-2'],
		paddingBlock: spacingVars['--spacing-4'],
	},
	dot: {
		width: 7,
		height: 7,
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: colorVars['--color-text-primary'],
		opacity: 0.3,
		transitionProperty: 'opacity',
		transitionDuration: '150ms',
		transitionTimingFunction: easeVars['--ease-move'],
	},
	currentDot: { opacity: 1 },
});

const liveDashboard = () => document.querySelector<HTMLElement>('[data-app-frame] main');

/**
 * Moves the live dashboard, the root layout's `main`, from where it's laid out at `base` over `frame`, or back in place
 * once it's unset. Slides there when `animate`.
 */
function placeLive(base: DOMRect, frame: HTMLElement | null, animate: boolean): void {
	const main = liveDashboard();
	if (!main) {
		return;
	}
	main.style.transition =
		animate && !reducesMotion() ? `transform ${duration.medium}s, border-radius ${duration.medium}s` : '';
	if (!frame) {
		main.style.transform = '';
		main.style.borderRadius = '';
		main.style.overflow = '';
		return;
	}
	const to = frame.getBoundingClientRect();
	const scale = to.width / base.width;
	main.style.transformOrigin = '0 0';
	main.style.transform = `translate(${to.left - base.left}px, ${to.top - base.top}px) scale(${scale})`;
	main.style.borderRadius = `${28 / scale}px`;
	main.style.overflow = 'hidden';
}

/**
 * Every dashboard as a card side by side, like an app switcher. The current one is the live dashboard, shrunk into its
 * card, and the others show their pane layouts. Choosing one opens it.
 */
export function DashboardOverview({ currentId, onClose }: { currentId: string; onClose: () => void }) {
	const router = useRouter();
	const dashboards = useDashboards();
	const cards = useRef<HTMLDivElement>(null);
	const live = useRef<HTMLDivElement>(null);
	const [shown, setShown] = useState(() =>
		Math.max(
			dashboards.findIndex(({ id }) => id === currentId),
			0,
		),
	);
	// Where the live dashboard is laid out, which the cards match the shape of
	const [base] = useState(() => liveDashboard()?.getBoundingClientRect() ?? new DOMRect(0, 0, 9, 16));

	const [initial] = useState(shown);

	useLayoutEffect(() => {
		const list = cards.current!;
		const card = list.children[initial];
		if (card instanceof HTMLElement) {
			list.scrollLeft = card.offsetLeft - (list.clientWidth - card.offsetWidth) / 2;
		}
		placeLive(base, live.current, true);
		const main = liveDashboard();
		// Above the overview, and pressed through to its card
		main?.style.setProperty('pointer-events', 'none');
		main?.style.setProperty('z-index', '21');
		return () => {
			placeLive(base, null, true);
			main?.style.removeProperty('pointer-events');
			// Unless it opened again meanwhile
			const reset = () => {
				if (!document.querySelector('[data-ios-overview]')) {
					main?.style.removeProperty('z-index');
				}
			};
			setTimeout(reset, reducesMotion() ? 0 : duration.medium * 1000);
		};
		// Only placed when it opens, scrolling moves it after that
	}, [base, initial]);

	const onScroll = () => {
		const list = cards.current!;
		placeLive(base, live.current, false);
		const width = list.firstElementChild instanceof HTMLElement ? list.firstElementChild.offsetWidth : 1;
		setShown(Math.round(list.scrollLeft / (width + 16)));
	};

	const open = (id: string) => {
		onClose();
		if (id !== currentId) {
			void router.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: id } });
		}
	};

	return (
		<div data-ios-overview="" {...stylex.props(styles.overview)}>
			<div ref={cards} {...stylex.props(styles.cards)} onScroll={onScroll}>
				{dashboards.map((dashboard) => {
					const current = dashboard.id === currentId;
					return (
						<button key={dashboard.id} type="button" {...stylex.props(styles.card)} onClick={() => open(dashboard.id)}>
							<div
								ref={current ? live : undefined}
								style={{ aspectRatio: `${base.width} / ${base.height}` }}
								{...stylex.props(styles.cardFrame, current && styles.currentFrame)}
							>
								{!current && <PreviewNode node={dashboard.layout} />}
							</div>
							<span {...stylex.props(styles.cardName)}>{dashboardName(dashboard)}</span>
						</button>
					);
				})}
			</div>
			<div aria-hidden {...stylex.props(styles.dots)}>
				{dashboards.map((dashboard, index) => (
					<span key={dashboard.id} {...stylex.props(styles.dot, index === shown && styles.currentDot)} />
				))}
			</div>
		</div>
	);
}
