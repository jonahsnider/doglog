/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agents from "../agents.js";
import type * as analytics from "../analytics.js";
import type * as apiKeys from "../apiKeys.js";
import type * as auth from "../auth.js";
import type * as cloudDashboards from "../cloudDashboards.js";
import type * as compatibility from "../compatibility.js";
import type * as crons from "../crons.js";
import type * as dashboardSync from "../dashboardSync.js";
import type * as extensions from "../extensions.js";
import type * as http from "../http.js";
import type * as invites from "../invites.js";
import type * as mcp from "../mcp.js";
import type * as pairings from "../pairings.js";
import type * as presence from "../presence.js";
import type * as registry from "../registry.js";
import type * as relay from "../relay.js";
import type * as releases from "../releases.js";
import type * as robotProjects from "../robotProjects.js";
import type * as runs from "../runs.js";
import type * as sso from "../sso.js";
import type * as storage from "../storage.js";
import type * as teamKeys from "../teamKeys.js";
import type * as teams from "../teams.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agents: typeof agents;
  analytics: typeof analytics;
  apiKeys: typeof apiKeys;
  auth: typeof auth;
  cloudDashboards: typeof cloudDashboards;
  compatibility: typeof compatibility;
  crons: typeof crons;
  dashboardSync: typeof dashboardSync;
  extensions: typeof extensions;
  http: typeof http;
  invites: typeof invites;
  mcp: typeof mcp;
  pairings: typeof pairings;
  presence: typeof presence;
  registry: typeof registry;
  relay: typeof relay;
  releases: typeof releases;
  robotProjects: typeof robotProjects;
  runs: typeof runs;
  sso: typeof sso;
  storage: typeof storage;
  teamKeys: typeof teamKeys;
  teams: typeof teams;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  posthog: import("@posthog/convex/events-only/_generated/component.js").ComponentApi<"posthog">;
  mcp: import("@convex-dev/mcp/_generated/component.js").ComponentApi<"mcp">;
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  authApple: import("@convex-dev/auth/components/apple/_generated/component.js").ComponentApi<"authApple">;
  authGoogle: import("@convex-dev/auth/components/google/_generated/component.js").ComponentApi<"authGoogle">;
};
