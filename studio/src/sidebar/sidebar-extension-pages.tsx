import { useSelector } from '@tanstack/react-store';
import { useLocation } from '@tanstack/react-router';
import { AppContextMenu } from '@/components/app-context-menu';
import { PageIcon } from '@/extensions/page-icon';
import { hiddenPagesStore, isWithinPage, setPageHidden, useExtensionPages } from '@/extensions/pages';
import { SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';

/** The pages of the user's extensions, after Studio's own */
export function SidebarExtensionPages() {
	const pathname = useLocation({ select: (location) => location.pathname });
	const hidden = new Set(useSelector(hiddenPagesStore));
	return useExtensionPages()
		.filter(({ id }) => !hidden.has(id))
		.map((item) => (
			<SidebarMenuItem key={item.id}>
				<AppContextMenu
					items={[{ label: 'Hide from sidebar', onSelect: () => setPageHidden(item.id, true) }]}
					label="Page actions"
				>
					<SidebarMenuButton
						isActive={isWithinPage(pathname, item.href)}
						href={item.href}
						tooltip={`${item.page.name} (${item.extension.manifest.name})`}
					>
						<PageIcon item={item} />
						<span className="overflow-fade">{item.page.name}</span>
					</SidebarMenuButton>
				</AppContextMenu>
			</SidebarMenuItem>
		));
}
