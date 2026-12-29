# Enable single sign-on for a Cloud team

Use a separate confidential OpenID Connect client for each team. The provider must restrict that client to eligible team members, including when it refreshes tokens. Anyone who can sign in to the client can join the team. Keep at least one independently enrolled admin with a working passkey or other sign-in method.

1. Confirm the team's Cloud document ID with its admin. The number users enter in Studio is a lookup key. Cloud does not use the team's editable number to grant access.
2. Register the exact callback URL `<CONVEX_SITE_URL>/oauth/sso/<team number>` with the provider. Use the deployment's HTTP actions origin. For Team 581, the path is `/oauth/sso/581`.
3. Enable the authorization code flow with S256 PKCE, `client_secret_basic`, and the `openid offline_access` scopes. The provider must support discovery, publish signing keys, and return a signed ID token on sign-in and refresh. Set `promptConsent` to `true` for providers that require an explicit consent prompt for offline access.
4. In the Cloud deployment, add the team to the JSON object in `AUTH_SSO_PROVIDERS`. Preserve existing entries. Keep the client secret on the server. See the [Pawth example](#pawth-example) below.
5. Sign in to your personal Cloud account in Studio. Under **Cloud → Team**, choose **Join a team with SSO** and enter your team number. If you already belong to that team, choose **Switch membership to SSO**. Admins must make sure another admin remains and step down before switching. Revoke outstanding invite links when switching members to SSO. Those links still grant independent membership. For encrypted teams, choose **Add a device** on a device that has the team secret and share that link with the verified member.

## Remove access

Remove the person from the provider's eligible group first. Removing them only in Cloud lets them join again through SSO. Cloud attempts renewal after 80% of the ID token's remaining lifetime. If renewal fails, Cloud removes the SSO-managed membership at token expiry. A provider outage can also trigger removal.

Leaving or losing access deletes the SSO grant. The person stays signed in to Cloud and can join another team. Memberships that never switched to SSO remain independent. Remove those separately in Cloud.

To disable SSO for a team, remove its configuration entry. This stops renewal for that team.

## Pawth example

Replace the placeholders with Team 581's Cloud ID and the credentials from Pawth.

```json
{
	"581": {
		"teamId": "<Cloud team document ID>",
		"issuer": "https://pawth.frc581.com",
		"clientId": "<client ID>",
		"clientSecret": "<client secret>"
	}
}
```
