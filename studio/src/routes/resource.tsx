// Opens a link to a resource, see the extensions spec's link to resources
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { HStack } from '@astryxdesign/core/HStack';
import { Spinner } from '@astryxdesign/core/Spinner';
import { createFileRoute, redirect, useLocation } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import LinkIcon from 'lucide-react/icons/link';
import { type ReactNode, useEffect, useState } from 'react';
import { cloudSessionStore } from '@/cloud/session';
import { CloudSignIn } from '@/cloud/sign-in';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { DownloadButton } from '@/desktop/download-button';
import { supportsExtensions } from '@/embed/mode';
import { ResourceNeedsUserError } from '@/extensions/open-recording';
import { chooseRecording, resourceRefSchema, resourceTimeSchema, showResource } from '@/extensions/resources';
import { isMobileDevice } from '@/lib/mobile-layout';
import { desktopLink, openLinkInDesktop } from '@/lib/studio-links';
import type { ResourceRef } from '../../../packages/extension-sdk/src/resources';

export const Route = createFileRoute('/resource')({
	validateSearch: (search: Record<string, unknown>): { ref?: ResourceRef | undefined; time?: number | undefined } => ({
		ref: resourceRefSchema.safeParse(search['ref']).data,
		time: resourceTimeSchema.safeParse(search['time']).data,
	}),
	beforeLoad: ({ location, preload, search: { ref } }) => {
		if (!supportsExtensions) {
			return redirect({ to: '/', replace: true });
		}
		if (!STUDIO_NATIVE && !preload && ref && isInCloud(ref)) {
			openLinkInDesktop(location.href);
		}
		return undefined;
	},
	component: ResourceLink,
});

/** Whether the desktop app can open the log too. Other logs are only where this browser last read them. */
function isInCloud(ref: ResourceRef): boolean {
	const source = ref.type === 'entry' ? ref.source : ref;
	return source.type === 'source' && source.kind === 'recording' && source.cloud !== undefined;
}

function ResourceLink() {
	const { ref, time } = Route.useSearch();
	return ref ? (
		<OpenResource key={JSON.stringify([ref, time])} target={ref} time={time} />
	) : (
		<ResourceLinkError description="The link is invalid or unsupported." />
	);
}

function OpenResource({ target, time }: { target: ResourceRef; time: number | undefined }) {
	const signedIn = useSelector(cloudSessionStore, (session) => session !== null);
	const [failure, setFailure] = useState<{ error: Error; signedIn: boolean }>();
	// react-doctor-disable-next-line react-doctor/no-derived-useState -- The link's key remounts this component when the target changes. Equivalent router objects must not reopen it.
	const [ref] = useState(target);
	useEffect(() => {
		const controller = new AbortController();
		showResource(ref, { time, replace: true, signal: controller.signal }).catch((error: unknown) => {
			if (!controller.signal.aborted) {
				setFailure({ error: error instanceof Error ? error : new Error(String(error)), signedIn });
			}
		});
		return () => controller.abort();
	}, [ref, signedIn, time]);
	const error = failure?.signedIn === signedIn ? failure.error : undefined;
	if (error === undefined) {
		return <Opening />;
	}
	const needs = error instanceof ResourceNeedsUserError ? error.needs : undefined;
	if (needs === 'sign-in') {
		return <CloudSignIn description="Use your team account to open this link." />;
	}
	if (needs === 'file' && (ref.type === 'source' || ref.type === 'entry')) {
		return (
			<ResourceLinkError
				description={`${error.message} Choose the file to open it.`}
				action={<Button label="Choose file" variant="primary" onClick={() => chooseRecording(ref, { time })} />}
			/>
		);
	}
	return (
		<ResourceLinkError
			description={error.message}
			action={needs === 'desktop-app' && !isMobileDevice() && <OpenInDesktop />}
		/>
	);
}

function OpenInDesktop() {
	const href = useLocation({ select: (location) => location.href });
	return (
		<>
			<Button label="Open in desktop app" href={desktopLink(href)} />
			<DownloadButton />
		</>
	);
}

function Opening() {
	return (
		<Center height="100%" role="status">
			<Spinner size="lg" label="Opening…" />
		</Center>
	);
}

function ResourceLinkError({ description, action }: { description: string; action?: ReactNode }) {
	return (
		<PageEmptyState
			icon={<LinkIcon />}
			title="Couldn’t open link"
			description={description}
			actions={
				<HStack gap={2} hAlign="center" wrap="wrap">
					{action}
					<BackToDashboards />
				</HStack>
			}
		/>
	);
}
