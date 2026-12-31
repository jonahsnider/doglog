import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { HStack, Layout, LayoutContent, LayoutHeader, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { spacingVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { Link as RouterLink } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { dragRegion } from '@/desktop/title-bar';

const styles = stylex.create({
	breadcrumbs: {
		// Let the link's hit area extend into the header padding.
		marginBlock: `calc(-1 * ${spacingVars['--spacing-1']})`,
	},
	breadcrumb: {
		fontFamily: typographyVars['--font-family-heading'],
		fontSize: typeScaleVars['--text-heading-1-size'],
		fontWeight: typeScaleVars['--text-heading-1-weight'],
		lineHeight: typeScaleVars['--text-heading-1-leading'],
	},
	section: {
		display: 'grid',
		columnGap: spacingVars['--spacing-10'],
		rowGap: spacingVars['--spacing-4'],
		gridTemplateColumns: {
			default: 'minmax(0, 1fr)',
			'@media (min-width: 64rem)': '14rem minmax(0, 1fr)',
		},
	},
	// Stays in view beside a long section's content. The page's padding already insets it from the top.
	sectionHeader: {
		position: { default: null, '@media (min-width: 64rem)': 'sticky' },
		top: 0,
		alignSelf: 'start',
	},
});

// A parent path also matches the child route. Only mark the actual page as current.
function ParentLink({ href, ...props }: ComponentProps<'a'>) {
	return <RouterLink to={href} activeOptions={{ exact: true }} {...props} />;
}

export function UtilityPage({
	title,
	parent,
	actions,
	children,
}: {
	title: string;
	parent?: { title: string; href: string };
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Layout
			contentWidth={896}
			header={
				// Leaves room for the macOS title bar, see `app-sidebar.css`
				<LayoutHeader {...dragRegion} data-title-bar-inset="centered" hasDivider>
					<HStack vAlign="center" wrap="wrap" gap={2}>
						<StackItem size="fill">
							{parent ? (
								<>
									<Breadcrumbs xstyle={styles.breadcrumbs}>
										<BreadcrumbItem as={ParentLink} href={parent.href} xstyle={styles.breadcrumb}>
											{parent.title}
										</BreadcrumbItem>
										<BreadcrumbItem isCurrent xstyle={styles.breadcrumb}>
											{title}
										</BreadcrumbItem>
									</Breadcrumbs>
									<VisuallyHidden as="h1">{title}</VisuallyHidden>
								</>
							) : (
								<Heading level={1}>{title}</Heading>
							)}
						</StackItem>
						{actions}
					</HStack>
				</LayoutHeader>
			}
			content={
				<LayoutContent data-page-scroll padding={4}>
					{children}
				</LayoutContent>
			}
		/>
	);
}

/**
 * One group of a utility page, with its title and description beside its content on wide screens and above it on
 * narrow ones. Separate groups with a `Divider`.
 */
export function UtilityPageSection({
	id,
	title,
	description,
	children,
}: {
	/** Lets links scroll to the section, ex. `/settings#simulator` */
	id?: string;
	title: string;
	description?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section id={id} {...stylex.props(styles.section)}>
			<VStack gap={1} xstyle={styles.sectionHeader}>
				<Heading level={2}>{title}</Heading>
				{description !== undefined && (
					<Text type="supporting" color="secondary">
						{description}
					</Text>
				)}
			</VStack>
			<VStack gap={6}>{children}</VStack>
		</section>
	);
}
