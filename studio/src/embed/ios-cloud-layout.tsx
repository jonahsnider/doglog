import { LinkProvider } from '@astryxdesign/core/Link';
import * as stylex from '@stylexjs/stylex';
import { Outlet } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { frameStyles as styles } from '@/app-frame-styles';
import { CloudProvider } from '@/cloud/cloud-background';
import { RouterLink } from '@/components/router-link';
import { queryClient } from '@/storage/listing';

// The native navigation stack provides the title, back button and tab bar.
export function CloudLayout() {
	return (
		<LinkProvider component={RouterLink}>
			<QueryClientProvider client={queryClient}>
				<CloudProvider>
					<main {...stylex.props(styles.frame)}>
						<Outlet />
					</main>
				</CloudProvider>
			</QueryClientProvider>
		</LinkProvider>
	);
}
