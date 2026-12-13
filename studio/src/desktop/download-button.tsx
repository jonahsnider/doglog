import { Button, type ButtonSize } from '@astryxdesign/core/Button';
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup';
import { DropdownMenu, DropdownMenuItem, type DropdownMenuTriggerProps } from '@astryxdesign/core/DropdownMenu';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import DownloadIcon from 'lucide-react/icons/download';
import type { ReactNode } from 'react';
import { isMobileDevice } from '@/lib/mobile-layout';

import { downloads, downloadsUrl, type Platform } from './downloads';

const platformNames: Record<Platform, string> = { macos: 'macOS', windows: 'Windows', linux: 'Linux' };

function detectPlatform(): Platform | undefined {
	if (isMobileDevice()) {
		return undefined;
	}
	const ua = navigator.userAgent;
	if (ua.includes('Win')) {
		return 'windows';
	}
	if (ua.includes('Mac')) {
		return 'macos';
	}
	if (ua.includes('Linux')) {
		return 'linux';
	}
	return undefined;
}

/** Downloads the desktop app for the user's platform, with the other platforms in a menu */
export function DownloadButton({ size }: { size?: ButtonSize }) {
	const platform = detectPlatform();
	const primary = downloads.find((download) => download.platform === platform);
	const items = downloads.map((download) => (
		<DropdownMenuItem key={download.file} label={download.label} href={downloadsUrl + download.file} />
	));

	if (!primary) {
		return (
			<DropdownMenu button={{ label: 'Download', variant: 'primary', size, icon: <DownloadIcon /> }} alignment="center">
				{items}
			</DropdownMenu>
		);
	}

	return (
		<ButtonGroup label="Download the desktop app">
			<Button
				label={`Download for ${platformNames[primary.platform]}`}
				variant="primary"
				size={size}
				icon={<DownloadIcon />}
				href={downloadsUrl + primary.file}
			/>
			<DropdownMenu
				button={{ label: 'Other platforms', variant: 'primary', size, isIconOnly: true, icon: <ChevronDownIcon /> }}
				hasChevron={false}
				alignment="end"
			>
				{items}
			</DropdownMenu>
		</ButtonGroup>
	);
}

export function DownloadMenu({ renderTrigger }: { renderTrigger: (props: DropdownMenuTriggerProps) => ReactNode }) {
	return (
		<DropdownMenu placement="above" renderTrigger={renderTrigger}>
			{downloads.map(({ file, label }) => (
				<DropdownMenuItem key={file} label={label} href={downloadsUrl + file} />
			))}
		</DropdownMenu>
	);
}
