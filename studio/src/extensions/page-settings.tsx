import { Divider } from '@astryxdesign/core/Divider';
import { ListItem } from '@astryxdesign/core/List';
import { Switch } from '@astryxdesign/core/Switch';
import { useSelector } from '@tanstack/react-store';
import { SettingsGroup } from '@/components/settings-group';
import { UtilityPageSection } from '@/components/utility-page';
import { useMobileLayout } from '@/lib/mobile-layout';
import { hiddenPagesStore, setPageHidden, useExtensionPages } from './pages';

/** Shows and hides pages in the sidebar, once there are any */
export function ExtensionPageSettings() {
	const pages = useExtensionPages();
	const mobile = useMobileLayout();
	const hidden = new Set(useSelector(hiddenPagesStore));
	if (pages.length === 0) {
		return null;
	}
	return (
		<>
			<Divider />
			<UtilityPageSection
				title="Pages"
				description={
					mobile
						? 'Choose which pages to show in the sidebar.'
						: 'Choose which pages to show in the sidebar. You can still open hidden pages from the command palette.'
				}
			>
				<SettingsGroup maxHeight="26.5rem">
					{pages.map(({ id, page, extension }) => (
						<ListItem
							key={id}
							label={page.name}
							description={extension.manifest.name}
							endContent={
								<Switch
									label={`Show ${page.name} in the sidebar`}
									isLabelHidden
									value={!hidden.has(id)}
									onChange={(shown) => setPageHidden(id, !shown)}
								/>
							}
						/>
					))}
				</SettingsGroup>
			</UtilityPageSection>
		</>
	);
}
