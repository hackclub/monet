// Tables for the apps people connect to Monet's MCP server. better-auth's oauth-provider reads and
// writes them, so the names on the left must stay as it expects.
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { people } from "./monet";
import { session, user } from "./schema";

const id = () => text("id").primaryKey();
const day = (name: string) => timestamp(name, { withTimezone: true });
const list = (name: string) => text(name).array();
const clientId = () =>
  text("client_id")
    .notNull()
    .references(() => oauthClient.clientId, { onDelete: "cascade" });
const userId = () => text("user_id").references(() => user.id, { onDelete: "cascade" });
const sessionId = () => text("session_id").references(() => session.id, { onDelete: "set null" });

/** Keys that sign access tokens. The private half is encrypted with BETTER_AUTH_SECRET. */
export const jwks = pgTable("jwks", {
  id: id(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: day("created_at").notNull(),
  expiresAt: day("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

export const oauthClient = pgTable(
  "oauth_client",
  {
    id: id(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled"),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: list("scopes"),
    clientCredentialsScopes: list("client_credentials_scopes"),
    userId: userId(),
    createdAt: day("created_at"),
    updatedAt: day("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: list("contacts"),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: list("redirect_uris").notNull(),
    postLogoutRedirectUris: list("post_logout_redirect_uris"),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: list("grant_types"),
    responseTypes: list("response_types"),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens"),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
  },
  (t) => [index("oauth_client_user_idx").on(t.userId)],
);

export const oauthResource = pgTable("oauth_resource", {
  id: id(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: list("allowed_scopes"),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required"),
  disabled: boolean("disabled"),
  createdAt: day("created_at"),
  updatedAt: day("updated_at"),
  policyVersion: integer("policy_version"),
  metadata: jsonb("metadata"),
});

export const oauthClientResource = pgTable(
  "oauth_client_resource",
  {
    id: id(),
    clientId: clientId(),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: day("created_at"),
  },
  (t) => [
    uniqueIndex("oauth_client_resource_idx").on(t.clientId, t.resourceId),
    index("oauth_client_resource_resource_idx").on(t.resourceId),
  ],
);

export const oauthRefreshToken = pgTable(
  "oauth_refresh_token",
  {
    id: id(),
    token: text("token").notNull().unique(),
    clientId: clientId(),
    sessionId: sessionId(),
    userId: userId().notNull(),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: list("resources"),
    requestedUserInfoClaims: list("requested_user_info_claims"),
    expiresAt: day("expires_at").notNull(),
    createdAt: day("created_at").notNull(),
    revoked: day("revoked"),
    rotatedAt: day("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: day("rotation_replay_expires_at"),
    authTime: day("auth_time"),
    confirmation: jsonb("confirmation"),
    scopes: list("scopes").notNull(),
  },
  (t) => [
    index("oauth_refresh_token_client_idx").on(t.clientId),
    index("oauth_refresh_token_session_idx").on(t.sessionId),
    index("oauth_refresh_token_user_idx").on(t.userId),
    index("oauth_refresh_token_code_idx").on(t.authorizationCodeId),
  ],
);

export const oauthAccessToken = pgTable(
  "oauth_access_token",
  {
    id: id(),
    token: text("token").notNull().unique(),
    clientId: clientId(),
    sessionId: sessionId(),
    userId: userId(),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: list("resources"),
    requestedUserInfoClaims: list("requested_user_info_claims"),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
    expiresAt: day("expires_at").notNull(),
    createdAt: day("created_at").notNull(),
    revoked: day("revoked"),
    confirmation: jsonb("confirmation"),
    scopes: list("scopes").notNull(),
  },
  (t) => [
    index("oauth_access_token_client_idx").on(t.clientId),
    index("oauth_access_token_session_idx").on(t.sessionId),
    index("oauth_access_token_user_idx").on(t.userId),
    index("oauth_access_token_code_idx").on(t.authorizationCodeId),
    index("oauth_access_token_refresh_idx").on(t.refreshId),
  ],
);

/** Someone said yes to an app. Every token names the row it came from, so deleting it ends them. */
export const oauthConsent = pgTable(
  "oauth_consent",
  {
    id: id(),
    clientId: clientId(),
    userId: userId(),
    referenceId: text("reference_id"),
    resources: list("resources"),
    requestedUserInfoClaims: list("requested_user_info_claims"),
    scopes: list("scopes").notNull(),
    createdAt: day("created_at").notNull(),
    updatedAt: day("updated_at").notNull(),
  },
  (t) => [
    index("oauth_consent_client_idx").on(t.clientId),
    index("oauth_consent_user_idx").on(t.userId),
  ],
);

export const oauthClientAssertion = pgTable("oauth_client_assertion", {
  id: id(),
  expiresAt: day("expires_at").notNull(),
});

/** A change an app asked for. Nothing happens until its owner confirms what `summary` says. */
export const mcpChanges = pgTable(
  "mcp_changes",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    personId: text("person_id")
      .notNull()
      .references(() => people.id),
    clientId: clientId(),
    kind: text("kind").notNull(),
    input: jsonb("input").notNull(),
    summary: list("summary").notNull(),
    /** Where it can be confirmed. Money, seats and teams only on the website. */
    confirmIn: text("confirm_in", { enum: ["website", "chat"] }).notNull(),
    status: text("status", { enum: ["waiting", "done", "declined"] })
      .notNull()
      .default("waiting"),
    createdAt: day("created_at").notNull().defaultNow(),
  },
  (t) => [index("mcp_changes_person_idx").on(t.personId)],
);
