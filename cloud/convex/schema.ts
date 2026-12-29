import { unitPreferences } from '@doglog/dashboards/data/unit-preferences';
import { zodToConvex } from 'convex-helpers/server/zod4';
import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const releaseChannel = v.union(v.literal('stable'), v.literal('nightly'), v.literal('dev'), v.literal('web'));

const ssoClient = v.object({
	issuer: v.string(),
	clientId: v.string(),
	clientSecret: v.string(),
	promptConsent: v.boolean(),
});

export default defineSchema({
	// Desktop publishes a version number. The web app publishes a commit because several deploys share a version.
	releases: defineTable({ channel: releaseChannel, version: v.string() }).index('by_channel', ['channel']),
	ssoProviders: defineTable({
		teamId: v.id('teams'),
		number: v.string(),
		revision: v.string(),
		grantEpoch: v.optional(v.string()),
		// Keep the code reserved when an admin disables a previously configured provider.
		client: v.union(ssoClient, v.null()),
	})
		.index('by_team', ['teamId'])
		.index('by_number', ['number']),
	ssoFlows: defineTable({
		revision: v.optional(v.string()),
		setup: v.optional(ssoClient),
		verified: v.optional(v.boolean()),
		number: v.string(),
		teamId: v.id('teams'),
		issuer: v.string(),
		clientId: v.string(),
		state: v.string(),
		proof: v.string(),
		nonce: v.string(),
		verifier: v.string(),
		redirectTo: v.string(),
		userId: v.id('users'),
		membershipId: v.optional(v.id('memberships')),
		ticket: v.optional(
			v.object({
				code: v.string(),
				subject: v.string(),
				expires: v.number(),
				refresh: v.string(),
			}),
		),
	})
		.index('by_state', ['state'])
		.index('by_proof', ['proof']),
	ssoGrants: defineTable({
		grantEpoch: v.optional(v.string()),
		userId: v.id('users'),
		teamId: v.id('teams'),
		number: v.string(),
		issuer: v.string(),
		subject: v.string(),
		clientId: v.string(),
		refresh: v.string(),
		expires: v.number(),
	}).index('by_identity', ['teamId', 'issuer', 'subject']),
	users: defineTable({
		units: v.optional(zodToConvex(unitPreferences)),
		displayName: v.optional(v.string()),
		// Set once the account signs up with or links the provider
		apple: v.optional(v.literal(true)),
		google: v.optional(v.literal(true)),
	}),
	// An Apple or Google sign-in started to link the provider to an account, found by the hash of the flow's state.
	// finishing is only set inside the transaction that finishes it, see `finishLinking`.
	oauthLinks: defineTable({
		userId: v.id('users'),
		stateHash: v.string(),
		finishing: v.optional(v.literal(true)),
	})
		.index('by_state_hash', ['stateHash'])
		.index('by_user', ['userId'])
		.index('by_finishing', ['finishing']),
	// defaults are settings every member's Studio uses until they set their own.
	// While rotation is pending, even a confirmed key is invalid.
	// secretCheck is set while the team uses end-to-end encryption, see the team-secret spec. It's derived from the team
	// secret, so Studio can tell whether its copy is current, but can't be used to decrypt anything. epoch goes up each
	// time end-to-end encryption is turned on or off or the secret is replaced, and Cloud refuses edits made before.
	teams: defineTable({
		name: v.string(),
		defaults: v.optional(v.object({ teamNumber: v.optional(v.number()) })),
		apiKeyNeeded: v.optional(v.literal(true)),
		epoch: v.number(),
		secretCheck: v.optional(v.bytes()),
	}),
	robotLinks: defineTable({
		teamId: v.id('teams'),
		robotId: v.string(),
		relayEnabled: v.optional(v.boolean()),
		systemcore: v.optional(
			v.object({
				hash: v.string(),
				epoch: v.number(),
				uploads: v.optional(v.bytes()),
				relay: v.bytes(),
			}),
		),
		name: v.string(),
	})
		.index('by_team', ['teamId'])
		.index('by_robot', ['robotId']),
	relayPeers: defineTable({
		peer: v.string(),
		membershipId: v.optional(v.id('memberships')),
		deviceHash: v.optional(v.string()),
		teamId: v.id('teams'),
		epoch: v.number(),
		version: v.number(),
		linkId: v.optional(v.id('robotLinks')),
		expiresAt: v.number(),
	})
		.index('by_peer', ['peer'])
		.index('by_team', ['teamId']),
	relayConnections: defineTable({
		linkId: v.id('robotLinks'),
		provider: v.string(),
		viewer: v.string(),
		session: v.string(),
		accepted: v.boolean(),
		turn: v.boolean(),
		connected: v.boolean(),
		offer: v.optional(v.bytes()),
		answer: v.optional(v.bytes()),
		providerTicket: v.optional(v.string()),
		viewerTicket: v.optional(v.string()),
	})
		.index('by_provider', ['provider'])
		.index('by_viewer', ['viewer'])
		.index('by_session', ['session'])
		.index('by_link', ['linkId']),
	// Anonymous retry keys expire independently of the lifetime aggregate.
	relaySessions: defineTable({ session: v.string() }).index('by_session', ['session']),
	relayTotals: defineTable({ views: v.number() }),
	memberships: defineTable(
		v.union(
			v.object({
				userId: v.id('users'),
				teamId: v.id('teams'),
				role: v.literal('admin'),
				inviteToken: v.optional(v.string()),
			}),
			v.object({
				userId: v.id('users'),
				teamId: v.id('teams'),
				role: v.literal('member'),
				sso: v.optional(v.id('ssoGrants')),
			}),
		),
	)
		.index('by_user', ['userId'])
		.index('by_team', ['teamId'])
		.index('by_invite_token', ['inviteToken']),
	// A dashboard shared with a team. Its updates are stored by the dashboard sync Worker, see `cloudDashboards.ts`, so
	// this only changes when it's shared or deleted.
	cloudDashboards: defineTable({
		teamId: v.id('teams'),
		dashboardId: v.string(),
	})
		.index('by_team_and_dashboard', ['teamId', 'dashboardId'])
		.index('by_dashboard', ['dashboardId']),
	// A robot project shared with a team, see the cloud-robot-projects spec. data is Studio's JSON with the project's
	// config, its folder in the team's storage, and its models, encrypted with the team secret and iv set with end-to-end
	// encryption, like dashboard updates. Studio matches robot names, since Cloud can't read them. revision goes up with
	// each save, so a save made over someone else's is refused.
	robotProjects: defineTable({
		teamId: v.id('teams'),
		projectId: v.string(),
		revision: v.number(),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
	}).index('by_team_and_project', ['teamId', 'projectId']),
	registry: defineTable({
		id: v.string(),
		name: v.string(),
		version: v.string(),
		studioVersion: v.string(),
		hash: v.string(),
		storageId: v.id('_storage'),
		updatedAt: v.number(),
	}).index('by_manifest_id', ['id']),
	registryGrants: defineTable({ teamId: v.id('teams'), extensionId: v.id('registry') })
		.index('by_team_extension', ['teamId', 'extensionId'])
		.index('by_extension', ['extensionId']),
	// Each publish writes a new .doglogx file in team storage. Only the manifest ID and digest are encoded here.
	extensions: defineTable({
		teamId: v.id('teams'),
		key: v.string(),
		revision: v.string(),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
	}).index('by_team_and_key', ['teamId', 'key']),
	// A Studio window viewing one of the team's Cloud dashboards, see `presence.ts`. data is who's viewing it and which
	// pane they're on, encrypted with the team secret and iv set with end-to-end encryption, like dashboard updates.
	presence: defineTable({
		teamId: v.id('teams'),
		dashboardId: v.string(),
		userId: v.id('users'),
		sessionId: v.string(),
		epoch: v.number(),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
		expiresAt: v.number(),
		/** When the window started viewing the dashboard, for analytics. Missing on rows from before it was added. */
		viewedSince: v.optional(v.number()),
	})
		.index('by_team', ['teamId'])
		.index('by_session', ['sessionId']),
	// The team's storage connection as JSON, or encrypted with the team secret with end-to-end encryption.
	storageConnections: defineTable(
		v.union(
			v.object({ teamId: v.id('teams'), connection: v.string() }),
			v.object({ teamId: v.id('teams'), iv: v.bytes(), ciphertext: v.bytes() }),
		),
	).index('by_team', ['teamId']),
	// A run in the team's storage, see the log-storage spec. key is what Studio groups the run's files by, so devices
	// adding files to the same run at once don't make two. The rest are the run's details, unset until someone says.
	// updatedAt is the commit timestamp of the last change, so devices can sync only what changed. Runs and files from
	// before it was added don't have one, devices get them when they sync everything.
	runs: defineTable({
		teamId: v.id('teams'),
		updatedAt: v.optional(v.commitTs()),
		key: v.optional(v.string()),
		start: v.optional(v.string()),
		duration: v.optional(v.number()),
		event: v.optional(v.string()),
		match: v.optional(v.string()),
		team: v.optional(v.number()),
		auto: v.optional(v.boolean()),
		teleop: v.optional(v.boolean()),
	})
		.index('by_team', ['teamId'])
		.index('by_team_and_key', ['teamId', 'key'])
		.index('by_team_and_updatedAt', ['teamId', 'updatedAt']),
	// A log or video in a run, by its path in storage. A YouTube video has no path. runId is unset for a file added
	// through the API without a run, until a member's Studio groups it. missing is set when a complete listing of the
	// storage didn't have it, and changedAt is when its path last changed, so listings from before don't count.
	runFiles: defineTable({
		teamId: v.id('teams'),
		runId: v.optional(v.id('runs')),
		kind: v.union(v.literal('log'), v.literal('video')),
		path: v.optional(v.string()),
		size: v.optional(v.number()),
		camera: v.optional(v.string()),
		offset: v.optional(v.number()),
		youtube: v.optional(v.string()),
		missing: v.optional(v.literal(true)),
		changedAt: v.number(),
		updatedAt: v.optional(v.commitTs()),
	})
		.index('by_team_and_path', ['teamId', 'path'])
		.index('by_run', ['runId'])
		.index('by_team_and_updatedAt', ['teamId', 'updatedAt'])
		.searchIndex('search_path', { searchField: 'path', filterFields: ['teamId'] }),
	// A run or file that was deleted, so devices that synced it remove it too. Kept for a while, see `forgetDeletions`.
	runDeletions: defineTable({
		teamId: v.id('teams'),
		table: v.union(v.literal('runs'), v.literal('runFiles')),
		id: v.string(),
		updatedAt: v.commitTs(),
	}).index('by_team_and_updatedAt', ['teamId', 'updatedAt']),
	// An admin who connected agents as the team, see `agents.ts`. Kept after they leave, so the team's connections they
	// made are still listed.
	teamAgentAdmins: defineTable({
		teamId: v.id('teams'),
		membershipId: v.id('memberships'),
		userId: v.id('users'),
	}).index('by_team_and_membership', ['teamId', 'membershipId']),
	// The team's API key, by its SHA-256 hash. A pending key works once it's confirmed written to storage, which
	// replaces the current one, see the cloud-api spec.
	apiKeys: defineTable({
		teamId: v.id('teams'),
		hash: v.string(),
		pending: v.optional(v.number()),
	})
		.index('by_team', ['teamId'])
		.index('by_hash', ['hash']),
});
