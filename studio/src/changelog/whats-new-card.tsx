import { Link } from '@astryxdesign/core/Link';
import { Card } from '@astryxdesign/core/Card';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { IconButton } from '@astryxdesign/core/IconButton';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import SparklesIcon from 'lucide-react/icons/sparkles';
import XIcon from 'lucide-react/icons/x';
import { AnimatePresence, domAnimation, LazyMotion, m } from 'motion/react';
import { dismissUpdate, useUnseenUpdate } from '@/changelog/changelog';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';

const styles = stylex.create({
	card: {
		position: 'relative',
		marginBottom: spacingVars['--spacing-1'],
	},
	dismiss: {
		position: 'absolute',
		insetInlineEnd: spacingVars['--spacing-1-5'],
		top: spacingVars['--spacing-1-5'],
	},
});

/**
 * Announces the newest product update at the bottom of the sidebar until it's dismissed.
 * The collapsed sidebar shows an icon instead, which calls `onShow` to show the card, see `sidebar-ui.css`.
 */
export function WhatsNewCard({ onShow }: { onShow: () => void }) {
	const update = useUnseenUpdate();
	const transition = useMotionTransition({ duration: duration.exit, ease: easing.exit });

	return (
		<>
			{update && (
				<SidebarMenu data-whats-new-icon="">
					<SidebarMenuItem>
						<SidebarMenuButton onClick={onShow}>
							<SparklesIcon color="var(--color-icon-accent)" />
							<span>What’s new</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			)}
			<LazyMotion features={domAnimation} strict>
				<AnimatePresence initial={false}>
					{update && (
						<m.section
							key={update.id}
							aria-label="What's new"
							exit={{ opacity: 0, scale: 0.95 }}
							transition={transition}
							data-whats-new-card=""
							{...stylex.props(styles.card)}
						>
							<Card padding={3} elevation="low">
								<VStack gap={1}>
									<Text type="supporting" color="accent" weight="medium">
										What’s new
									</Text>
									<Text as="h2" type="label" weight="medium">
										{update.title}
									</Text>
									<Text as="p" type="supporting" color="secondary">
										{update.description}{' '}
										<Link href={update.url} isExternalLink type="inherit">
											Learn more
										</Link>
									</Text>
								</VStack>
								<IconButton
									label="Dismiss"
									icon={<XIcon />}
									variant="ghost"
									size="sm"
									xstyle={styles.dismiss}
									onClick={dismissUpdate}
								/>
							</Card>
						</m.section>
					)}
				</AnimatePresence>
			</LazyMotion>
		</>
	);
}
