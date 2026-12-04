// Opens a link to a file or folder in the team's storage, see the log-storage spec's link to a file or folder
import { Center } from '@astryxdesign/core/Center';
import { Spinner } from '@astryxdesign/core/Spinner';
import { createFileRoute, Navigate, useLocation, useNavigate } from '@tanstack/react-router';
import { useConvexAuth, useQuery } from 'convex/react';
import LinkIcon from 'lucide-react/icons/link';
import { useEffect, useRef, useState } from 'react';
import { CloudSignIn } from '@/cloud/sign-in';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { logLinkTarget } from '@/link-previews/log-link-preview';
import { openLinkInDesktop } from '@/lib/studio-links';
import { type CloudRuns, useCloudRuns } from '@/storage/cloud-runs';
import { fetchRunsAt } from '@/storage/cloud-runs-fetch';
import { type Listing, canReach, useListing } from '@/storage/listing';
import { openRun } from '@/storage/open-run';
import { cloudRuns } from '@/storage/runs';
import { useTeamStorage } from '@/storage/team-storage';
import type { Run } from '@/sync/runs';
import { api } from '../../../cloud/convex/_generated/api.js';

export const Route = createFileRoute('/logs/$')({
	beforeLoad: ({ location, preload }) => {
		if (!STUDIO_DESKTOP && !preload && logLinkTarget(location.pathname) !== undefined) {
			openLinkInDesktop(location.pathname);
		}
	},
	component: LogLink,
});

/** A run's logs to open, or the folder to show in Files */
type LinkTarget = { type: 'run'; run: Run } | { type: 'folder'; folder: string };

/** What a link points to in the storage: a log opens only that log, other folders and files show in Files */
function resolve(cloud: CloudRuns, listing: Listing, path: string): LinkTarget | undefined {
	for (const run of cloudRuns(cloud, listing)) {
		const log = run.logs.find((other) => other.stored === path);
		if (log) {
			return { type: 'run', run: { ...run, logs: [log] } };
		}
	}
	if (listing.files.some((file) => file.path.startsWith(`${path}/`))) {
		return { type: 'folder', folder: path };
	}
	if (listing.files.some((file) => file.path === path)) {
		return { type: 'folder', folder: path.split('/').slice(0, -1).join('/') };
	}
	return undefined;
}

function LogLink() {
	const target = logLinkTarget(useLocation({ select: (location) => location.pathname }));
	const storage = useTeamStorage();
	if (target === undefined) {
		return <LogLinkError description="The link is invalid or unsupported." />;
	}
	if (!storage) {
		return <WaitForStorage />;
	}
	// The Logs page explains that the storage needs the desktop app
	return canReach(storage.connection) ? <OpenLogLink key={target} target={target} /> : <Navigate to="/logs" replace />;
}

function WaitForStorage() {
	const { isLoading, isAuthenticated } = useConvexAuth();
	if (isLoading) {
		return <Opening />;
	}
	if (!isAuthenticated) {
		return <CloudSignIn description="Use your team account to open this link." />;
	}
	return <WaitForTeamStorage />;
}

/** Cloud sends the storage connection once this device can read it, see the team-secret spec */
function WaitForTeamStorage() {
	const stored = useQuery(api.storage.get);
	const [timedOut, setTimedOut] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setTimedOut(true), 15_000);
		return () => clearTimeout(timer);
	}, []);
	if (stored === null) {
		return <LogLinkError description="Your team doesn’t have storage, or you aren’t on the team this link is from." />;
	}
	if (timedOut) {
		return (
			<LogLinkError description="Check your connection, and that this device was added to your team in Cloud, then try again." />
		);
	}
	return <Opening />;
}

function OpenLogLink({ target }: { target: string }) {
	const listing = useListing();
	const cloud = useCloudRuns();
	const navigate = useNavigate();
	// Older runs aren't on every device, so the runs at the link's path load first
	const [fetched, setFetched] = useState(false);
	useEffect(() => {
		fetchRunsAt(target)
			.catch(() => {})
			.finally(() => setFetched(true));
	}, [target]);
	const found = fetched && listing.data && cloud ? resolve(cloud, listing.data, target) : undefined;
	const opened = useRef(false);
	useEffect(() => {
		if (found?.type !== 'run' || opened.current) {
			return;
		}
		opened.current = true;
		const open = async () => {
			await openRun(found.run);
			await navigate({ to: '/', replace: true });
		};
		void open();
	}, [found, navigate]);

	if (listing.error) {
		return <LogLinkError description={`Couldn’t list your team’s storage: ${listing.error.message}`} />;
	}
	if (fetched && listing.data && cloud && !found) {
		return <LogLinkError description="It was moved or deleted from your team’s storage." />;
	}
	if (found?.type === 'folder') {
		return <Navigate to="/logs" search={{ folder: found.folder }} replace />;
	}
	return <Opening />;
}

function Opening() {
	return (
		<Center height="100%" role="status">
			<Spinner size="lg" label="Opening…" />
		</Center>
	);
}

function LogLinkError({ description }: { description: string }) {
	return (
		<PageEmptyState
			icon={<LinkIcon />}
			title="Couldn’t open link"
			description={description}
			actions={<BackToDashboards />}
		/>
	);
}
