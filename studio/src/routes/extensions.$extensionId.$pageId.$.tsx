import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Center } from '@astryxdesign/core/Center';
import { HStack } from '@astryxdesign/core/Layout';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import { createFileRoute, redirect, useLocation } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import FileQuestionMarkIcon from 'lucide-react/icons/file-question-mark';
import PuzzleIcon from 'lucide-react/icons/puzzle';
import { useState } from 'react';
import type { Pane } from '@doglog/dashboards/panes/layout';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { useDataSnapshot } from '@/data/data-store';
import { dragRegion } from '@/desktop/title-bar';
import { supportsExtensions } from '@/embed/mode';
import { useExtensions } from '@/extensions/manager';
import {
	extensionsReady,
	type PageItem,
	pageLocation,
	pageOptionsStore,
	setPageOption,
	useExtensionPage,
} from '@/extensions/pages';
import { PlacementContext } from '@/extensions/placement';
import { pageWidgetType } from '@/extensions/registration';
import { useMobileLayout } from '@/lib/mobile-layout';
import { WidgetOptions } from '@/panes/widget-options';

export const Route = createFileRoute('/extensions/$extensionId/$pageId/$')({
	beforeLoad: () => (supportsExtensions ? undefined : redirect({ to: '/', replace: true })),
	component: ExtensionPageRoute,
});

const styles = stylex.create({
	// As tall as the options button, so the header is the same height without one
	header: { flexShrink: 0, minHeight: '3rem' },
	options: { marginInlineStart: 'auto' },
	content: { flex: 1, minHeight: 0 },
});

function ExtensionPageRoute() {
	const { extensionId, pageId } = Route.useParams();
	const id = `${extensionId}/${pageId}`;
	const item = useExtensionPage(id);
	const ready = useSelector(extensionsReady);
	const extensions = useExtensions();
	if (item) {
		return <ExtensionPage key={id} item={item} />;
	}
	if (!ready) {
		return (
			<Center height="100%">
				<Spinner aria-label="Loading page" />
			</Center>
		);
	}
	const inactive = extensions.find(
		({ manifest }) => manifest.id === extensionId && manifest.pages?.some((page) => page.id === pageId) === true,
	);
	if (inactive) {
		return (
			<PageEmptyState
				icon={<PuzzleIcon />}
				title={`${inactive.manifest.name} isn’t running`}
				description={inactive.error ?? 'Turn on the extension to open this page.'}
				actions={<Button label="Manage extensions" href="/settings/extensions" />}
			/>
		);
	}
	return (
		<PageEmptyState
			icon={<FileQuestionMarkIcon />}
			title="Page not found"
			description="The extension may have been removed, or it may no longer have this page."
			actions={<BackToDashboards />}
		/>
	);
}

/** One instance of a widget that fills the page, with its own options and no bindings */
function ExtensionPage({ item: { extension, page, widget, id, href } }: { item: PageItem }) {
	const type = pageWidgetType(extension, widget);
	const mobile = useMobileLayout();
	const pane: Pane = {
		kind: 'pane',
		id: page.id,
		widget: { type: type.id, config: { options: useSelector(pageOptionsStore(id)) } },
	};
	const options = useDataSnapshot(() => optionValues(type, pane.widget, [], mobile));
	const setOption = (option: string, value: string | undefined) => setPageOption(id, option, value);

	const publicHref = useLocation({ select: (location) => location.publicHref });
	const current = pageLocation(href, publicHref);
	const [shown, setShown] = useState(publicHref);
	if (current && shown !== publicHref) {
		setShown(publicHref);
	}
	// The location changes before the next page replaces this one, which shouldn't show anything else until then
	const location = current ?? pageLocation(href, shown) ?? { path: '/', query: {} };

	return (
		<>
			{/* Leaves room for the macOS title bar, see `app-sidebar.css` */}
			<HStack
				{...dragRegion}
				data-title-bar-inset
				xstyle={styles.header}
				paddingInline={3}
				paddingBlock={2}
				vAlign="center"
				gap={2}
			>
				<Text as="h1" type="label" weight="semibold" maxLines={1}>
					{page.name}
				</Text>
				{type.options !== undefined && type.options.length > 0 && (
					<div {...stylex.props(styles.options)}>
						<WidgetOptions
							paneId={page.id}
							type={type}
							widget={pane.widget}
							bindings={[]}
							onOptionChange={setOption}
							disabled={false}
						/>
					</div>
				)}
			</HStack>
			<Divider />
			<div {...stylex.props(styles.content)}>
				<PlacementContext value={{ type: 'page', id: page.id, name: page.name, ...location }}>
					<type.component bindings={[]} options={options} setOption={setOption} layout={pane} paneId={page.id} />
				</PlacementContext>
			</div>
		</>
	);
}
