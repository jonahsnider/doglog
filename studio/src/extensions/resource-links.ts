// Links to resources and answers extensions' requests about them, see the extensions spec's link to resources
import * as z from 'zod';
import { currentCloudScope } from '@/cloud/session';
import { canCopyDashboardLink } from '@/dashboards/copy-dashboard-link';
import { getDashboard } from '@/dashboards/dashboards';
import { desktopLink, studioLink } from '@/lib/studio-links';
import type {
	ResourceOptions,
	ResourceReply,
	ResourceRef,
	ResourceRequest,
} from '../../../packages/extension-sdk/src/resources';
import { getExtensions } from './manager';
import { fromRouterLink } from './page-links';
import { pageHref } from './pages';
import { findExtension, openResource, resolveResource, resourceRefSchema, resourceTimeSchema } from './resources';
import { findSource, sourceRef } from './source-refs';

const requestSchema = z.object({
	action: z.enum(['open', 'link', 'share']),
	ref: resourceRefSchema,
	time: resourceTimeSchema,
}) satisfies z.ZodType<ResourceRequest>;

/** A reference as it is now, ex. a log that was still loading when it was made is a recording once it's loaded */
function current(ref: ResourceRef): ResourceRef {
	if (ref.type === 'entry') {
		const source = findSource(ref.source);
		return source ? { ...ref, source: sourceRef(source) } : ref;
	}
	const source = ref.type === 'source' ? findSource(ref) : undefined;
	return source ? sourceRef(source) : ref;
}

function resourcePathname(ref: ResourceRef, time: number | undefined): string {
	if (ref.type === 'page') {
		return fromRouterLink(pageHref(findExtension(ref).manifest, ref));
	}
	const query = `/resource?ref=${encodeURIComponent(JSON.stringify(ref))}`;
	return time === undefined ? query : `${query}&time=${time}`;
}

/** A link that opens a resource in Studio on this device */
export function resourceLink(ref: ResourceRef, { time }: ResourceOptions = {}): string {
	const target = current(ref);
	const source = target.type === 'entry' ? target.source : target;
	if (source.type === 'source' && source.kind === 'session') {
		throw new Error('Only logs that finished loading have links.');
	}
	const pathname = resourcePathname(target, time);
	return STUDIO_NATIVE ? desktopLink(pathname) : location.origin + pathname;
}

/** A link teammates can open, `undefined` for what only this device has */
export function sharedResourceLink(ref: ResourceRef, { time }: ResourceOptions = {}): string | undefined {
	const target = current(ref);
	switch (target.type) {
		case 'source':
		case 'entry': {
			const source = target.type === 'entry' ? target.source : target;
			const stored = source.kind === 'recording' && source.cloud !== undefined && currentCloudScope() !== undefined;
			return stored ? studioLink(resourcePathname(target, time)) : undefined;
		}
		case 'dashboard': {
			const dashboard = getDashboard(target.id);
			return dashboard && canCopyDashboardLink(dashboard) ? studioLink(`/shared/${dashboard.id}`) : undefined;
		}
		case 'pane': {
			const pane = resolveResource(target);
			return pane?.type === 'pane' && canCopyDashboardLink(pane.dashboard)
				? studioLink(resourcePathname(target, undefined))
				: undefined;
		}
		default: {
			// Everyone on the team has these
			const shared = getExtensions().some(
				({ manifest, source }) => manifest.id === target.extension && (source === 'team' || source === 'managed'),
			);
			return shared ? studioLink(resourcePathname(target, undefined)) : undefined;
		}
	}
}

async function execute(request: unknown): Promise<string | undefined> {
	const { action, ref, time } = requestSchema.parse(request);
	switch (action) {
		case 'open':
			await openResource(ref, { time });
			return undefined;
		case 'link':
			return resourceLink(ref, { time });
		default:
			return sharedResourceLink(ref, { time });
	}
}

/** Answer an extension's request */
export async function replyResource(request: unknown, reply: unknown): Promise<void> {
	if (!(reply instanceof MessagePort)) {
		return;
	}
	const send = (message: ResourceReply) => reply.postMessage(message, []);
	try {
		send({ opening: true });
		send({ value: await execute(request) });
	} catch (error) {
		send({ error: error instanceof Error ? error.message : String(error) });
	}
	reply.close();
}
