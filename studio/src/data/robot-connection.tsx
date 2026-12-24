import { Button } from '@astryxdesign/core/Button';
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Link } from '@astryxdesign/core/Link';
import { settingsStore, updateSettings } from '@/settings';
import { toastManager } from '@/components/toast';

// Even a failed robot probe can mark an HTTPS page as mixed content. One click releases all pending work in this tab.
let allowed =
	STUDIO_NATIVE ||
	STUDIO_SYSTEMCORE ||
	import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1' ||
	settingsStore.get().alwaysAllowRobotConnections;
let resume: () => void;
const ready = new Promise<void>((resolve) => {
	resume = resolve;
});
let toast: string | undefined;

export function allowRobotConnection(): void {
	allowed = true;
	resume();
	if (toast !== undefined) {
		toastManager.close(toast);
		toast = undefined;
	}
}

settingsStore.subscribe(({ alwaysAllowRobotConnections }) => {
	if (!allowed && alwaysAllowRobotConnections) {
		allowRobotConnection();
	}
});

export async function waitForRobotConnection(): Promise<void> {
	if (allowed) {
		return;
	}
	toast ??= toastManager.add({
		title: 'Connect to robot?',
		description: (
			<>
				Your robot sends data without encryption.{' '}
				<Link href="https://doglog.dev/studio/connection-warning" isExternalLink type="inherit">
					Why Chrome may say “Not secure”
				</Link>
			</>
		),
		timeout: 0,
		action: (
			<ButtonGroup label="Robot connection">
				<Button label="Connect" size="sm" onClick={allowRobotConnection} />
				<DropdownMenu
					button={{ label: 'Connection options', size: 'sm', isIconOnly: true, icon: <ChevronDownIcon /> }}
					hasChevron={false}
					placement="above"
					alignment="end"
				>
					<DropdownMenuItem
						label="Always connect"
						onClick={() => updateSettings({ alwaysAllowRobotConnections: true })}
					/>
				</DropdownMenu>
			</ButtonGroup>
		),
	});
	await ready;
}
