import { Link } from '@astryxdesign/core/Link';
import { toastManager } from '@/components/toast';

// Even a failed robot probe can mark an HTTPS page as mixed content. One click releases all pending work in this tab.
let allowed = STUDIO_NATIVE || STUDIO_SYSTEMCORE;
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

export async function waitForRobotConnection(): Promise<void> {
	if (allowed) {
		return;
	}
	toast ??= toastManager.add({
		title: 'Allow robot connections?',
		description: (
			<>
				Your robot sends data without encryption.{' '}
				<Link href="https://doglog.dev/studio/connection-warning" isExternalLink type="inherit">
					Why Chrome may say “Not secure”
				</Link>
			</>
		),
		timeout: 0,
		actionProps: { children: 'Connect', onClick: allowRobotConnection },
	});
	await ready;
}
