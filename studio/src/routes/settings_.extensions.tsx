import { attempt, confirmExtension, offerInstall } from '@/extensions/confirmation';
import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useState } from 'react';
import { setManagedEnabled, useManagedIssues } from '@/cloud/managed-extensions';
import { cloudSessionStore } from '@/cloud/session';
import { SettingsGroup } from '@/components/settings-group';
import { toastManager } from '@/components/toast';
import { UtilityPage, UtilityPageSection } from '@/components/utility-page';
import { saveFileAs } from '@/data/export-live';
import { supportsExtensions } from '@/embed/mode';
import {
	connectExtension,
	exportExtension,
	publishExtension,
	reloadExtension,
	removeExtension,
	setExtensionsDisabled,
	useExtensions,
	useExtensionsDisabled,
	type Extension,
} from '@/extensions/manager';
import { developmentUrl } from '@/extensions/manifest';
import { ExtensionPageSettings } from '@/extensions/page-settings';

export const Route = createFileRoute('/settings_/extensions')({
	beforeLoad: () => (supportsExtensions ? undefined : redirect({ to: '/', replace: true })),
	component: Extensions,
});

const styles = stylex.create({
	details: { overflowWrap: 'anywhere', userSelect: 'text', WebkitUserSelect: 'text' },
	error: { color: colorVars['--color-text-error'] },
});

const filter = { name: 'DogLog extension', extensions: ['doglogx'] };
const sources = { managed: 'Managed', team: 'Team', local: 'This device', development: 'Development' };

async function chooseExtension() {
	if (STUDIO_DESKTOP) {
		const path = await open({ filters: [filter] });
		return path === null ? undefined : new Uint8Array(await invoke<ArrayBuffer>('read_file', { path }));
	}
	const file = await new Promise<File | undefined>((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = '.doglogx';
		input.addEventListener('change', () => resolve(input.files?.[0]));
		input.addEventListener('cancel', () => resolve(undefined));
		input.click();
	});
	return file && new Uint8Array(await file.arrayBuffer());
}

function Extensions() {
	const extensions = useExtensions();
	const managed = useManagedIssues();
	const disabled = useExtensionsDisabled();
	const session = useSelector(cloudSessionStore);
	const [url, setUrl] = useState('');
	function menu(extension: Extension) {
		const { key, source } = extension;
		const { name, version, id } = extension.manifest;
		const expected = session ? { membershipId: session.membershipId, revision: extension.revision ?? null } : undefined;
		if (source === 'managed') {
			return (
				<Switch
					label={`Enable ${name} on this device`}
					isLabelHidden
					value={extension.disabled !== true}
					onChange={(value) => setManagedEnabled(id, value)}
				/>
			);
		}
		const items = [];
		if (source === 'development') {
			items.push({ id: 'reload', label: 'Reconnect', onClick: () => void attempt(() => reloadExtension(key)) });
		} else if (extension.unavailable !== true) {
			items.push({
				id: 'export',
				label: 'Export',
				onClick: () =>
					void attempt(() =>
						saveFileAs(
							new Blob([new Uint8Array(exportExtension(key))]),
							`${id}-${version}.doglogx`,
							filter,
							'Exported extension',
						),
					),
			});
		}
		if (source === 'local' && session) {
			const previous = extensions.find((item) => item.source === 'team' && item.manifest.id === id);
			items.push({
				id: 'publish',
				label: 'Publish to team',
				onClick: () =>
					confirmExtension({
						title: `Publish ${name} ${version} to your team?`,
						description: previous ? (
							<>
								This replaces {`${previous.manifest.name} ${previous.manifest.version}`.trim()} for everyone on your
								team. If the new version causes problems, you can install and publish the previous{' '}
								<Code size="inherit">.doglogx</Code> file.
							</>
						) : (
							'Everyone on your team will get this extension automatically on the web and desktop.'
						),
						label: 'Publish',
						run: () =>
							publishExtension(key, { membershipId: session.membershipId, revision: previous?.revision ?? null }),
					}),
			});
		}
		items.push({
			id: 'remove',
			label: 'Remove',
			onClick: () =>
				confirmExtension({
					title: `Remove ${name} ${version}${source === 'team' ? ' from your team' : ''}?`,
					description:
						source === 'team'
							? 'Everyone on your team will lose access to this copy.'
							: source === 'development'
								? 'Studio will stop connecting to this server.'
								: 'Studio will delete the copy on this device.',
					label: 'Remove',
					destructive: source !== 'development',
					run: () => removeExtension(key, expected),
				}),
		});
		return <MoreMenu label={`Options for ${name} (${sources[source]})`} size="sm" alignment="end" items={items} />;
	}

	return (
		<UtilityPage title="Extensions" parent={{ title: 'Settings', href: '/settings' }}>
			<VStack gap={8}>
				<UtilityPageSection
					title="Installed"
					description={
						<>
							Install a <Code size="inherit">.doglogx</Code> file to add widgets, pages, or log formats.
						</>
					}
				>
					<SettingsGroup maxHeight="26.5rem">
						{extensions.map((extension) => {
							const { manifest, source, url: address } = extension;
							const error =
								extension.error ??
								(source === 'managed' ? managed.find((item) => item.release.id === manifest.id)?.issue : undefined);
							const override =
								extension.active || extension.disabled === true || error !== undefined
									? undefined
									: extensions.find((item) => item.active && item.manifest.id === manifest.id);
							return (
								<ListItem
									key={extension.key}
									label={manifest.name}
									description={
										<span {...stylex.props(styles.details)}>
											{manifest.version} ({sources[source]})
											{override && ` — overridden by ${sources[override.source].toLowerCase()}`}
											<br />
											<Code size="inherit">{address ?? manifest.id}</Code>
											{manifest.logParsers?.map((parser) => (
												<span key={parser.id}>
													<br />
													{parser.name} (
													{parser.extensions.map((suffix, index) => (
														<span key={suffix}>
															{index > 0 && ', '}
															<Code size="inherit">{suffix}</Code>
														</span>
													))}
													)
												</span>
											))}
											{error !== undefined && (
												<span {...stylex.props(styles.error)}>
													<br />
													{error}
												</span>
											)}
										</span>
									}
									endContent={menu(extension)}
								/>
							);
						})}
						<ListItem
							label="Install from file"
							endContent={<Button label="Choose file" onClick={() => void offerInstall(chooseExtension)} />}
						/>
					</SettingsGroup>
				</UtilityPageSection>
				<ExtensionPageSettings />
				<Divider />
				<UtilityPageSection
					title="Development"
					description={
						<>
							Connect to a development server to test an extension. Use <Code size="inherit">localhost</Code> or an
							HTTPS URL.
						</>
					}
				>
					<TextInput
						label="Manifest URL"
						value={url}
						onChange={setUrl}
						placeholder="http://localhost:5173/manifest.json"
						autoComplete="off"
						hasSpellCheck={false}
					/>
					<HStack>
						<Button
							label="Connect"
							isDisabled={url.trim() === ''}
							tooltip={url.trim() ? undefined : 'Enter a manifest URL'}
							onClick={() => {
								let address;
								try {
									address = developmentUrl(url.trim()).href;
								} catch {
									toastManager.add({
										type: 'error',
										title: (
											<>
												Enter an HTTPS or <Code size="inherit">localhost</Code> URL for{' '}
												<Code size="inherit">manifest.json</Code>.
											</>
										),
									});
									return;
								}
								confirmExtension({
									title: 'Connect to this development server?',
									description: (
										<>
											Studio will load the extension from <Code size="inherit">{address}</Code> on this device.
										</>
									),
									label: 'Connect',
									run: async () => {
										await connectExtension(address);
										setUrl('');
									},
								});
							}}
						/>
					</HStack>
				</UtilityPageSection>
				<Divider />
				<UtilityPageSection
					title="Troubleshooting"
					description={
						<>
							{STUDIO_DESKTOP ? 'Launch Studio with ' : 'Add '}
							<Code size="inherit">{STUDIO_DESKTOP ? '--disable-extensions' : '?disableExtensions'}</Code>
							{STUDIO_DESKTOP ? '' : ' to the URL'} to start once without extensions.
						</>
					}
				>
					<Switch
						label="Disable extensions"
						description="Extensions stay installed on this device."
						value={disabled}
						onChange={setExtensionsDisabled}
					/>
				</UtilityPageSection>
			</VStack>
		</UtilityPage>
	);
}
