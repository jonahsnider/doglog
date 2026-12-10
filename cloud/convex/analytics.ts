// Product analytics for Cloud's main steps, see the platforms spec. Events carry only opaque account and team IDs.
import { PostHog } from '@posthog/convex';
import type { StorageConnection } from '@doglog/dashboards/agent/cloud-commands';
import { components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { env, type MutationCtx } from './_generated/server';

const posthog = new PostHog(components.posthog, { disabled: !env.POSTHOG_PROJECT_TOKEN });

/** Who made a change: Studio, an agent through the hosted MCP server, or a team's own tool through the API */
export type Source = 'studio' | 'agent' | 'api';

type CloudEvent =
	| { event: 'cloud:account_create'; signup_method: 'passkey' | 'apple' | 'google' }
	| { event: 'cloud:account_delete' }
	// Studio refreshes its sign-in when it opens with an old one, then hourly while open, see `auth.refreshSession`
	| { event: 'cloud:active'; team_id: Id<'teams'> | undefined }
	| {
			event:
				| 'cloud:team_create'
				| 'cloud:team_join'
				| 'cloud:team_leave'
				| 'cloud:team_delete'
				| 'cloud:member_remove'
				| 'cloud:invite_create'
				| 'cloud:dashboard_share'
				| 'cloud:storage_disconnect';
			team_id: Id<'teams'>;
			source: Source;
	  }
	| {
			event: 'cloud:storage_connect';
			team_id: Id<'teams'>;
			source: Source;
			is_encrypted: boolean;
			// Unknown with end-to-end encryption, which hides the connection from Cloud
			storage_provider: (StorageConnection & { kind: 's3' })['provider'] | 'sftp' | undefined;
	  }
	| { event: 'cloud:run_add' | 'cloud:run_delete'; team_id: Id<'teams'>; source: Source; run_count: number }
	| { event: 'cloud:video_add'; team_id: Id<'teams'>; source: Source; video_count: number }
	| { event: 'cloud:dashboard_view'; team_id: Id<'teams'>; duration_seconds: number }
	| { event: 'cloud:agent_disconnect'; team_id: Id<'teams'> | undefined; connection: 'account' | 'team' }
	// PostHog's MCP Analytics format, see https://posthog.com/docs/mcp-analytics/installation/other-languages. Never
	// with the call's input, result, or intent, which can name the team's runs and dashboards.
	| {
			event: '$mcp_tool_call';
			team_id: Id<'teams'> | undefined;
			source: 'studio' | 'agent';
			$mcp_source: 'posthog_mcp_analytics';
			$mcp_server_name: 'doglog';
			/** The agent's connection, or the account for Studio's own agent, since Cloud doesn't see their sessions */
			$session_id: string;
			$mcp_tool_name: string;
			$mcp_resource_name: string;
			$mcp_is_error: boolean;
			$mcp_error_type: 'validation' | 'error' | undefined;
			$mcp_duration_ms: number;
			/** The name the agent's app registered, ex. Claude */
			$mcp_client_name: string | undefined;
	  };

/**
 * Records an event by the account that caused it, or by the team when no account did, ex. through the API. Team events
 * belong to the team's group, so PostHog can count teams as well as accounts. Neither the account's person profile nor
 * the team's group gets any properties, only their IDs.
 */
export async function track(
	ctx: Pick<MutationCtx, 'scheduler'>,
	distinctId: Id<'users'> | Id<'teams'>,
	{ event, ...properties }: CloudEvent,
	timestamp?: Date,
) {
	const team = 'team_id' in properties ? properties.team_id : undefined;
	// Events with a group don't create it, so PostHog lists only teams identified here
	if (event === 'cloud:team_create' && team) {
		await posthog.groupIdentify(ctx, { groupType: 'team', groupKey: team, distinctId });
	}
	await posthog.capture(ctx, {
		distinctId,
		event,
		properties,
		...(team ? { groups: { team } } : {}),
		...(timestamp && { timestamp }),
	});
}
