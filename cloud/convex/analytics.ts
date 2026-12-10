// Product analytics for Cloud's main steps, see the platforms spec. Events carry only opaque account and team IDs.
import { PostHog } from '@posthog/convex';
import type { StorageConnection } from '../../studio/src/agent/cloud-commands.ts';
import { components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { env, type MutationCtx } from './_generated/server';

const posthog = new PostHog(components.posthog, { disabled: !env.POSTHOG_PROJECT_TOKEN });

/** Who made a change: Studio, an agent through the hosted MCP server, or a team's own tool through the API */
export type Source = 'studio' | 'agent' | 'api';

type CloudEvent =
	| { event: 'cloud:account_create'; signup_method: 'passkey' | 'apple' | 'google' }
	| { event: 'cloud:team_create' | 'cloud:team_join' | 'cloud:dashboard_share'; team_id: Id<'teams'>; source: Source }
	| {
			event: 'cloud:storage_connect';
			team_id: Id<'teams'>;
			source: Source;
			is_encrypted: boolean;
			// Unknown with end-to-end encryption, which hides the connection from Cloud
			storage_provider: (StorageConnection & { kind: 's3' })['provider'] | 'sftp' | undefined;
	  }
	| { event: 'cloud:run_add'; team_id: Id<'teams'>; source: Source; run_count: number };

/**
 * Records an event by the account that caused it, or by the team when no account did, ex. through the API. Team events
 * belong to the team's group, so PostHog can count teams as well as accounts. Neither the account's person profile nor
 * the team's group gets any properties, only their IDs.
 */
export async function track(
	ctx: MutationCtx,
	distinctId: Id<'users'> | Id<'teams'>,
	{ event, ...properties }: CloudEvent,
) {
	const team = 'team_id' in properties ? properties.team_id : undefined;
	// Events with a group don't create it, so PostHog lists only teams identified here
	if (event === 'cloud:team_create' && team) {
		await posthog.groupIdentify(ctx, { groupType: 'team', groupKey: team, distinctId });
	}
	await posthog.capture(ctx, { distinctId, event, properties, ...(team ? { groups: { team } } : {}) });
}
