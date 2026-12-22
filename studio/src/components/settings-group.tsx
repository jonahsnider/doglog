import { Card } from '@astryxdesign/core/Card';
import { VStack } from '@astryxdesign/core/Layout';
import { List } from '@astryxdesign/core/List';
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { Text } from '@astryxdesign/core/Text';
import { scrollFade } from '@/components/scroll-fade';
import * as stylex from '@stylexjs/stylex';
import { type ReactNode, useId } from 'react';

const styles = stylex.create({
	scroll: (maxHeight: string) => ({ maxHeight }),
});

export function SettingsHeading({ id, children }: { id?: string; children: string }) {
	return (
		<Text as="h3" id={id} type="label" weight="semibold">
			{children}
		</Text>
	);
}

/** A card of related rows, each a `ListItem` with its action at the end. With `maxHeight`, the card scrolls past it. */
export function SettingsGroup({
	title,
	heading = false,
	maxHeight,
	children,
}: {
	title?: string;
	heading?: boolean;
	maxHeight?: string;
	children: ReactNode;
}) {
	const titleId = useId();
	const list = (
		<List hasDividers density="spacious" aria-labelledby={title === undefined ? undefined : titleId}>
			{children}
		</List>
	);
	return (
		<VStack gap={1.5}>
			{title !== undefined &&
				(heading ? (
					<SettingsHeading id={titleId}>{title}</SettingsHeading>
				) : (
					<Text id={titleId} type="supporting" weight="semibold" color="secondary">
						{title}
					</Text>
				))}
			{/* The rows carry the inset, so the card has none */}
			<Card variant="muted" width="100%" padding={0}>
				{maxHeight === undefined ? (
					list
				) : (
					<ScrollableArea
						ref={scrollFade}
						data-scroll-fade=""
						label={title ?? 'Settings'}
						xstyle={styles.scroll(maxHeight)}
					>
						{list}
					</ScrollableArea>
				)}
			</Card>
		</VStack>
	);
}
