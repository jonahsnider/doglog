import { AnimatePresence } from 'motion/react';
// oxlint-disable max-lines -- The Files view's rows, dialogs, and drag and drop share its helpers
// The folders and files in the team's storage, see the log-storage spec's files
import { Icon } from '@astryxdesign/core/Icon';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@/components/dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import * as stylex from '@stylexjs/stylex';
import FileIcon from 'lucide-react/icons/file';
import FolderIcon from 'lucide-react/icons/folder';
import FolderPlusIcon from 'lucide-react/icons/folder-plus';
import UploadIcon from 'lucide-react/icons/upload';
import { type DragEvent, type SubmitEvent, useRef, useState } from 'react';
import { useHotkey } from '@tanstack/react-hotkeys';
import { ConfirmCloudDialog } from '@/cloud/confirm-cloud-action';
import { shortcuts } from '@/commands/shortcuts';
import { AppActionMenu, AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { toastManager } from '@/components/toast';
import { copyLogLink } from '@/storage/log-links';
import { chooseFiles } from '@/storage/choose-files';
import { type StorageFile, createStorage } from '@/storage/client';
import { joinPath } from '@/storage/connection';
import { cloudRunsStore, queueChanges } from '@/storage/cloud-runs';
import { fetchRunsAt } from '@/storage/cloud-runs-fetch';
import { parserExtensions } from '@/extensions/log-parsers';
import { useExtensions } from '@/extensions/manager';
import { entriesIn, type Entry, searchFiles } from '@/storage/entries-in';
import { isLogFileName } from '@/storage/format';
import { refreshListing } from '@/storage/listing';
import { moveChanges } from '@/storage/reconcile';
import { teamStorageStore, useTeamStorage } from '@/storage/team-storage';
import { addUploads } from '@/storage/uploads';
import { formatSize } from '@/sync/format';

const styles = stylex.create({
	list: { display: 'flex', flexDirection: 'column', margin: 0, padding: 0, listStyle: 'none' },
	row: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		minHeight: 36,
		paddingInline: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-background-muted'] },
	},
	dropTarget: { boxShadow: `inset 0 0 0 2px ${colorVars['--color-accent']}` },
	name: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		flex: 1,
		minWidth: 0,
		padding: 0,
		borderStyle: 'none',
		backgroundColor: 'transparent',
		color: 'inherit',
		font: 'inherit',
		textAlign: 'start',
		cursor: 'pointer',
	},
	fileName: { cursor: 'default' },
});

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
/** Searches show this many files, so typing stays fast in storage with thousands of them */
const maxResults = 200;
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** Make a change, with a toast while it runs, since moving a folder in S3-compatible storage copies every file in it */
async function change(action: string, doing: string, run: () => Promise<void>): Promise<void> {
	const team = teamStorageStore.get();
	if (!team) {
		return;
	}
	const toast = toastManager.add({ type: 'loading', title: doing });
	try {
		await run();
		toastManager.close(toast);
	} catch (error) {
		toastManager.update(toast, { type: 'error', title: `Couldn’t ${action}`, description: String(error) });
	} finally {
		refreshListing();
	}
}

const storage = () => createStorage(teamStorageStore.get()!.connection);

/** Paths of the files Cloud has at `path` or in it, when it's a folder */
function cloudPathsAt(path: string): string[] {
	return (cloudRunsStore.get()?.files ?? []).flatMap((file) =>
		file.path !== undefined && (file.path === path || file.path.startsWith(`${path}/`)) ? [file.path] : [],
	);
}

/** Delete a file or folder, which throws so the confirmation shows why it failed */
async function removeEntry(path: string): Promise<void> {
	try {
		await storage().remove(path);
		await fetchRunsAt(path);
		// Deleted in Studio, so they don't show as missing
		queueChanges(cloudPathsAt(path).map((file) => ({ type: 'remove', file: { path: file } })));
	} finally {
		refreshListing();
	}
}

/** Move a file or folder to `to`, and its files in Cloud with it */
async function moveEntry(from: string, to: string): Promise<void> {
	await storage().rename(from, to);
	// Older runs aren't on every device, the ones moving and the ones they join load first
	await Promise.all([fetchRunsAt(from), fetchRunsAt(to)]);
	const cloud = cloudRunsStore.get();
	if (cloud) {
		const moves = new Map(cloudPathsAt(from).map((path) => [path, to + path.slice(from.length)]));
		queueChanges(moveChanges(cloud, moves));
	}
}

/** Move a file or folder into `folder`, keeping its name */
const moveInto = (path: string, folder: string) => {
	const name = path.split('/').at(-1)!;
	if (parentOf(path) === folder || folder === path || folder.startsWith(`${path}/`)) {
		return;
	}
	void change(`move ${name}`, `Moving ${name}…`, () => moveEntry(path, joinPath(folder, name)));
};

function NameDialog({
	title,
	label,
	field = 'Name',
	initial,
	isPath = false,
	onSubmit,
	onClose,
}: {
	title: string;
	label: string;
	field?: string;
	initial: string;
	/** Takes a folder path from the root folder instead of a name, `''` for the root folder */
	isPath?: boolean;
	onSubmit: (name: string) => void;
	onClose: () => void;
}) {
	const [value, setValue] = useState(initial);
	const parts = value.split('/').map((part) => part.trim());
	const invalid = isPath
		? parts.some((part) => part === '.' || part === '..')
		: value.trim() === '' || value.includes('/') || value === '.' || value === '..';
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!invalid) {
			onSubmit(value.trim());
			onClose();
		}
	};
	return (
		<Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={400}>
			<form onSubmit={submit}>
				<Layout
					height="auto"
					header={<DialogHeader title={title} onOpenChange={(open) => !open && onClose()} />}
					content={
						<LayoutContent>
							<TextInput
								label={field}
								hasAutoFocus
								hasSpellCheck={false}
								value={value}
								width="100%"
								onChange={setValue}
							/>
						</LayoutContent>
					}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								<Button label="Cancel" variant="ghost" onClick={onClose} />
								<Button type="submit" label={label} variant="primary" isDisabled={invalid} />
							</HStack>
						</LayoutFooter>
					}
				/>
			</form>
		</Dialog>
	);
}

/** Lets entries be dropped on a folder to move them there */
function useMoveTarget(folder: string) {
	const [over, setOver] = useState(false);
	return {
		over,
		props: {
			onDragOver: (event: DragEvent) => {
				if (event.dataTransfer.types.includes('application/x-doglog-storage-path')) {
					event.preventDefault();
					event.dataTransfer.dropEffect = 'move';
					setOver(true);
				}
			},
			onDragLeave: () => setOver(false),
			onDrop: (event: DragEvent) => {
				setOver(false);
				const path = event.dataTransfer.getData('application/x-doglog-storage-path');
				if (path !== '') {
					event.preventDefault();
					moveInto(path, folder);
				}
			},
		},
	};
}

function Crumb({
	label,
	path,
	isCurrent,
	onOpen,
}: {
	label: string;
	path: string;
	isCurrent: boolean;
	onOpen: (path: string) => void;
}) {
	const { over, props } = useMoveTarget(path);
	return (
		<BreadcrumbItem
			{...props}
			xstyle={over && styles.dropTarget}
			isCurrent={isCurrent}
			onClick={isCurrent ? undefined : () => onOpen(path)}
		>
			{label}
		</BreadcrumbItem>
	);
}

function EntryRow({
	entry,
	parent,
	menu,
	onOpen,
	canMove,
}: {
	canMove: boolean;
	entry: Entry;
	/** The folder a search found it in, from the current folder */
	parent: string;
	menu: MenuEntry[];
	/** `undefined` for files Studio can't open */
	onOpen: (() => void) | undefined;
}) {
	const target = useMoveTarget(entry.path);
	const EntryIcon = entry.folder ? FolderIcon : FileIcon;
	const name = (
		<>
			<Icon icon={EntryIcon} size="sm" />
			<Text maxLines={1}>{entry.name}</Text>
			{parent !== '' && (
				<Text type="supporting" color="secondary" maxLines={1}>
					{parent}
				</Text>
			)}
		</>
	);
	return (
		// Dragging is a shortcut, Move… in the row's menu moves it from the keyboard
		// oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- See above
		<li
			draggable={canMove}
			// Tells the list's context menu which entry was right-clicked
			data-path={entry.path}
			onDragStart={(event) => {
				event.dataTransfer.setData('application/x-doglog-storage-path', entry.path);
				event.dataTransfer.effectAllowed = 'move';
			}}
			{...(entry.folder ? target.props : {})}
			{...stylex.props(styles.row, target.over && styles.dropTarget)}
		>
			{onOpen ? (
				<button type="button" onClick={onOpen} {...focusOutlineProps.focusVisible(undefined, styles.name)}>
					{name}
				</button>
			) : (
				<span {...stylex.props(styles.name, styles.fileName)}>{name}</span>
			)}
			<Text type="supporting" color="secondary" hasTabularNumbers>
				{entry.folder ? count(entry.files.length, 'file') : formatSize(entry.size)}
			</Text>
			<AppActionMenu
				label="Options"
				accessibleLabel={`Options for ${joinPath(parent, entry.name)}`}
				items={() => menu}
			/>
		</li>
	);
}

/** Browse and search the team's storage, open logs, upload to any folder, create folders, and rename, move, and delete anything */
export function FilesView({
	files,
	initialFolder = '',
	onOpen,
}: {
	files: readonly StorageFile[];
	initialFolder?: string | undefined;
	/** Open a log, given every file so logs with the same name can be told apart */
	onOpen: (file: StorageFile, files: readonly StorageFile[]) => void;
}) {
	const restriction = useTeamStorage()?.connection.restriction;
	const readOnly = restriction === 'read-only';
	const [folder, setCurrentFolder] = useState(initialFolder);
	const [search, setSearch] = useState('');
	const query = search.trim();
	const setFolder = (path: string) => {
		setCurrentFolder(path);
		setSearch('');
	};
	const searchRef = useRef<HTMLInputElement>(null);
	useHotkey(shortcuts.searchRuns, () => searchRef.current?.focus(), { conflictBehavior: 'allow' });
	// Installed extensions can open more kinds of logs
	useExtensions();
	const extensions = parserExtensions();
	const [created, setCreated] = useState<string[]>([]);
	const [dialog, setDialog] = useState<{ type: 'new-folder' } | { type: 'rename' | 'move' | 'delete'; entry: Entry }>();
	const found = query === '' ? undefined : searchFiles(files, folder, query);
	const entries = found?.slice(0, maxResults) ?? entriesIn(files, folder, created);
	const openEntry = (entry: Entry) => {
		if (entry.folder) {
			return () => setFolder(entry.path);
		}
		const [file] = entry.files;
		return file && isLogFileName(entry.name.toLowerCase(), extensions) ? () => onOpen(file, files) : undefined;
	};
	const parts = folder === '' ? [] : folder.split('/');

	const upload = async () => {
		const chosen = await chooseFiles();
		addUploads(chosen.map((file) => Object.assign(file, { path: joinPath(folder, file.name) })));
	};
	const menuFor = (entry: Entry): MenuEntry[] => [
		{ label: 'Copy link', onSelect: () => void copyLogLink(entry.path) },
		'separator',
		{ label: 'Rename…', disabled: restriction !== undefined, onSelect: () => setDialog({ type: 'rename', entry }) },
		{ label: 'Move…', disabled: restriction !== undefined, onSelect: () => setDialog({ type: 'move', entry }) },
		{ label: 'Delete…', disabled: restriction !== undefined, onSelect: () => setDialog({ type: 'delete', entry }) },
	];
	// A row's actions, or the folder's own when right-clicking around the rows
	const contextMenu = (target: Element): MenuEntry[] => {
		const path = target.closest<HTMLElement>('[data-path]')?.dataset['path'];
		const entry = entries.find((other) => other.path === path);
		return entry
			? menuFor(entry)
			: [
					...(folder === ''
						? []
						: [{ label: 'Copy link', onSelect: () => void copyLogLink(folder) }, 'separator' as const]),
					{ label: 'New folder…', disabled: readOnly, onSelect: () => setDialog({ type: 'new-folder' }) },
					{ label: 'Upload…', disabled: readOnly, onSelect: () => void upload() },
				];
	};

	return (
		<>
			<AppContextMenu items={contextMenu} label="File actions">
				<VStack gap={3}>
					<HStack gap={2} vAlign="center" wrap="wrap">
						<Breadcrumbs label="Folder">
							<Crumb label="Storage" path="" isCurrent={folder === ''} onOpen={setFolder} />
							{parts.map((part, index) => {
								const path = parts.slice(0, index + 1).join('/');
								return <Crumb key={path} label={part} path={path} isCurrent={path === folder} onOpen={setFolder} />;
							})}
						</Breadcrumbs>
						{!readOnly && (
							<HStack gap={2} hAlign="end" wrap="wrap">
								<Button
									label="New folder"
									size="sm"
									icon={<FolderPlusIcon />}
									onClick={() => setDialog({ type: 'new-folder' })}
								/>
								<Button label="Upload" size="sm" icon={<UploadIcon />} onClick={() => void upload()} />
							</HStack>
						)}
					</HStack>

					<TextInput
						ref={searchRef}
						type="search"
						label="Search files"
						isLabelHidden
						startIcon="search"
						placeholder="Search files"
						width="100%"
						value={search}
						onChange={setSearch}
					/>

					{entries.length === 0 ? (
						<Text color="secondary">{found ? 'No files match the search' : 'This folder is empty'}</Text>
					) : (
						<ul {...stylex.props(styles.list)}>
							{entries.map((entry) => (
								<EntryRow
									key={entry.path}
									entry={entry}
									canMove={!restriction}
									menu={menuFor(entry)}
									parent={found ? parentOf(entry.path).slice(folder === '' ? 0 : folder.length + 1) : ''}
									onOpen={openEntry(entry)}
								/>
							))}
						</ul>
					)}
					{found && found.length > maxResults && (
						<Text type="supporting" color="secondary">
							Showing {maxResults} of {found.length.toLocaleString()} files. Type more to narrow the search.
						</Text>
					)}
				</VStack>
			</AppContextMenu>
			<AnimatePresence>
				{dialog?.type === 'new-folder' && (
					<NameDialog
						title="New folder"
						label="Create"
						initial=""
						onClose={() => setDialog(undefined)}
						onSubmit={(name) => {
							const path = joinPath(folder, name);
							setCreated((current) => [...current, path]);
							setFolder(path);
						}}
					/>
				)}
				{dialog?.type === 'rename' && (
					<NameDialog
						title={`Rename ${dialog.entry.name}`}
						label="Rename"
						initial={dialog.entry.name}
						onClose={() => setDialog(undefined)}
						onSubmit={(name) => {
							const { entry } = dialog;
							if (name !== entry.name) {
								void change(`rename ${entry.name}`, `Renaming ${entry.name}…`, () =>
									moveEntry(entry.path, joinPath(parentOf(entry.path), name)),
								);
							}
						}}
					/>
				)}
				{dialog?.type === 'move' && (
					<NameDialog
						title={`Move ${dialog.entry.name}`}
						label="Move"
						field="Folder"
						initial={parentOf(dialog.entry.path)}
						isPath
						onClose={() => setDialog(undefined)}
						onSubmit={(path) => moveInto(dialog.entry.path, joinPath(path))}
					/>
				)}
			</AnimatePresence>
			<ConfirmCloudDialog
				open={dialog?.type === 'delete'}
				onOpenChange={() => setDialog(undefined)}
				label="Delete"
				destructive
				title={dialog?.type === 'delete' ? `Delete ${dialog.entry.name}?` : ''}
				description={
					dialog?.type === 'delete'
						? `${dialog.entry.folder ? `Deletes the folder and its ${count(dialog.entry.files.length, 'file')} from the team’s storage for everyone.` : 'Deletes the file from the team’s storage for everyone.'} This can’t be undone unless your storage keeps old versions.`
						: ''
				}
				failureMessage="Couldn’t delete it. Try again."
				onConfirm={async () => {
					if (dialog?.type === 'delete') {
						const { path } = dialog.entry;
						setCreated((current) => current.filter((other) => other !== path && !other.startsWith(`${path}/`)));
						await removeEntry(path);
					}
				}}
			/>
		</>
	);
}
