// Opens a link to a run in Cloud, see the log-storage spec's link to a run
import { Center } from '@astryxdesign/core/Center';
import { Spinner } from '@astryxdesign/core/Spinner';
import { createFileRoute, Navigate, useLocation, useNavigate } from '@tanstack/react-router';
import { useConvexAuth } from 'convex/react';
import LinkIcon from 'lucide-react/icons/link';
import { useEffect, useRef, useState } from 'react';
import { CloudSignIn } from '@/cloud/sign-in';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { runLinkTarget } from '@/link-previews/log-link-preview';
import { openLinkInDesktop } from '@/lib/studio-links';
import { useCloudRuns } from '@/storage/cloud-runs';
import { fetchRuns } from '@/storage/cloud-runs-fetch';
import { canReach, useListing } from '@/storage/listing';
import { openRun } from '@/storage/open-run';
import { cloudRuns } from '@/storage/runs';
import { useTeamStorage } from '@/storage/team-storage';

export const Route = createFileRoute('/runs/$')({
	beforeLoad: ({ location, preload }) => {
		if (!STUDIO_DESKTOP && !preload && runLinkTarget(location.pathname) !== undefined) {
			openLinkInDesktop(location.pathname);
		}
	},
	component: RunLink,
});

function RunLink() {
	const target = runLinkTarget(useLocation({ select: (location) => location.pathname }));
	const { isLoading, isAuthenticated } = useConvexAuth();
	const storage = useTeamStorage();
	if (target === undefined) {
		return <RunLinkError description="The link is invalid or unsupported." />;
	}
	if (isLoading) {
		return <Opening />;
	}
	if (!isAuthenticated && !storage) {
		return <CloudSignIn description="Use your team account to open this link." />;
	}
	if (!storage) {
		return <WaitForRuns />;
	}
	// The Logs page explains that the storage needs the desktop app
	return canReach(storage.connection) ? (
		<OpenRunLink key={target.id} id={target.id} />
	) : (
		<Navigate to="/logs" replace />
	);
}

/** Cloud sends the storage connection and runs once this device can read them, see the team-secret spec */
function WaitForRuns() {
	const [timedOut, setTimedOut] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setTimedOut(true), 15_000);
		return () => clearTimeout(timer);
	}, []);
	return timedOut ? (
		<RunLinkError description="Your team doesn’t have storage, or you aren’t on the team this link is from." />
	) : (
		<Opening />
	);
}

function OpenRunLink({ id }: { id: string }) {
	const cloud = useCloudRuns();
	const listing = useListing();
	const navigate = useNavigate();
	const run = cloud && cloudRuns(cloud, listing.data).find((candidate) => candidate.id === id);
	// Older runs aren't on every device, so a link to one loads it first
	const [fetched, setFetched] = useState(false);
	const hasCloud = cloud !== undefined;
	const found = run !== undefined;
	useEffect(() => {
		if (!hasCloud || found) {
			return;
		}
		fetchRuns([id])
			.catch(() => {})
			.finally(() => setFetched(true));
	}, [found, hasCloud, id]);
	const opened = useRef(false);
	useEffect(() => {
		if (!run || opened.current) {
			return;
		}
		opened.current = true;
		const open = async () => {
			await openRun(run);
			await navigate({ to: '/', replace: true });
		};
		void open();
	}, [navigate, run]);

	if (cloud && !run && fetched) {
		return <RunLinkError description="It was removed from your team’s runs, or it’s from another team." />;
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

function RunLinkError({ description }: { description: string }) {
	return (
		<PageEmptyState
			icon={<LinkIcon />}
			title="Couldn’t open link"
			description={description}
			actions={<BackToDashboards />}
		/>
	);
}
