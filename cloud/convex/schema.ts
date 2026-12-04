import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
	users: defineTable({
		displayName: v.optional(v.string()),
		encryptionKey: v.optional(v.object({ publicKey: v.bytes(), signature: v.bytes() })),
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
	// keyVersion is unset until the creator's Studio publishes the first team key. rotationPending is set when a
	// membership ends, until a remaining member's Studio publishes a fresh key. defaults are settings every member's
	// Studio uses until they set their own.
	// apiKeyNeeded is set when the team's API key must be replaced, until a member's Studio writes a new one to storage.
	teams: defineTable({
		name: v.string(),
		defaults: v.optional(v.object({ teamNumber: v.optional(v.number()) })),
		keyVersion: v.optional(v.number()),
		rotationPending: v.optional(v.literal(true)),
		apiKeyNeeded: v.optional(v.literal(true)),
	}),
	memberships: defineTable(
		v.union(
			v.object({
				userId: v.id('users'),
				teamId: v.id('teams'),
				role: v.literal('admin'),
				inviteToken: v.optional(v.string()),
			}),
			v.object({ userId: v.id('users'), teamId: v.id('teams'), role: v.literal('member') }),
		),
	)
		.index('by_user', ['userId'])
		.index('by_team', ['teamId'])
		.index('by_invite_token', ['inviteToken']),
	pendingJoins: defineTable({
		userId: v.id('users'),
		inviteToken: v.string(),
	})
		.index('by_user_and_invite', ['userId', 'inviteToken'])
		.index('by_invite_token', ['inviteToken']),
	// The team key, encrypted to one member's account key.
	teamKeys: defineTable({
		teamId: v.id('teams'),
		userId: v.id('users'),
		keyVersion: v.number(),
		wrappedKey: v.bytes(),
	}).index('by_team_user_and_version', ['teamId', 'userId', 'keyVersion']),
	// A dashboard shared with a team. seq is the last sequence number given to one of its updates. compactedSeq is the
	// latest snapshot that replaced every update before it, and compactedKeyVersion the key it's encrypted with.
	cloudDashboards: defineTable({
		teamId: v.id('teams'),
		dashboardId: v.string(),
		seq: v.number(),
		compactedSeq: v.optional(v.number()),
		compactedKeyVersion: v.optional(v.number()),
	})
		.index('by_team_and_dashboard', ['teamId', 'dashboardId'])
		.index('by_dashboard', ['dashboardId']),
	// An encrypted Loro update or snapshot. Cloud can't read it, only order and relay it.
	dashboardUpdates: defineTable({
		dashboardId: v.id('cloudDashboards'),
		seq: v.number(),
		keyVersion: v.number(),
		iv: v.bytes(),
		ciphertext: v.bytes(),
	}).index('by_dashboard_and_seq', ['dashboardId', 'seq']),
	// The team's storage connection, encrypted with the team key so Cloud can't read its credentials. keyVersion is the
	// team key it's encrypted with, Studio re-encrypts it with the current key after a rotation.
	storageConnections: defineTable({
		teamId: v.id('teams'),
		keyVersion: v.number(),
		iv: v.bytes(),
		ciphertext: v.bytes(),
	}).index('by_team', ['teamId']),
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
	// The team's API key, by its SHA-256 hash. A pending key works once it's confirmed written to storage, which
	// replaces the current one, see the cloud-api spec.
	apiKeys: defineTable({
		teamId: v.id('teams'),
		hash: v.string(),
		pending: v.optional(v.number()),
	})
		.index('by_team', ['teamId'])
		.index('by_hash', ['hash']),
	pairings: defineTable({
		userId: v.id('users'),
		expiresAt: v.number(),
		newDeviceKey: v.bytes(),
		approverKey: v.optional(v.bytes()),
		commitment: v.optional(v.bytes()),
		newDeviceNonce: v.optional(v.bytes()),
		approverNonce: v.optional(v.bytes()),
		credential: v.optional(v.object({ iv: v.bytes(), ciphertext: v.bytes() })),
	}).index('by_user', ['userId']),
});
