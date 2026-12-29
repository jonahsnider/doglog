# Set up single sign-on for a Cloud team

You need admin access to your Cloud team and permission to register a client with your OpenID Connect provider. Keep at least one admin who can sign in to Cloud independently.

## Connect your provider

1. In Studio, open **Cloud → Team → Single sign-on → Set up SSO**. Copy the **Callback URL**.
2. Register a confidential client with your provider. Use the exact callback URL. Restrict both sign-in and token renewal to eligible team members. Anyone who can use this client can join your team.
3. Enable the authorization code flow with S256 PKCE, `client_secret_basic`, and the `openid` and `offline_access` scopes. The provider must issue refresh tokens and signed ID tokens at sign-in and return a signed ID token on refresh. The issuer, authorization endpoint, token endpoint and signing keys must share a public HTTPS origin on port 443. The issuer must support OpenID Connect discovery.
4. In Studio, enter the **Issuer URL**, **Client ID** and **Client secret**. Turn on **Request consent at sign-in** if the provider requires explicit consent for offline access.
5. Choose **Test connection**. Check the provider's hostname, then continue and sign in with an eligible account. Studio checks sign-in and token renewal. Your admin membership stays independent.
6. Review the client and issuer, then choose **Enable SSO**. Complete the test and save within ten minutes.

## Invite members

Copy the **SSO code** under **Single sign-on** and share it with members. Each member signs in to their personal Cloud account, chooses **Cloud → Team → Join a team with SSO** and enters the code. Changing the team number in **Team defaults** leaves the code unchanged.

Existing members can choose **Switch membership to SSO**. An admin must make sure another admin remains and step down before switching. Revoke outstanding invite links if you want new members to use SSO. Those links still grant independent membership. For encrypted teams, choose **Add a device** on a device that has the team secret and share the link with the verified member.

## Update or disable SSO

Choose **Edit SSO**, enter the client secret again, test the connection and choose **Save SSO changes**. The current connection stays active until you save. Rotating just the secret preserves existing grants. Changing the issuer or client ID stops renewal for previous grants.

Choose **Disable SSO** and confirm to stop new SSO joins and token renewal. Existing SSO memberships end when their ID tokens expire. Independent memberships and personal accounts stay intact.

To remove one member, revoke access at the provider first, then remove the member in Studio. Otherwise they can rejoin. Cloud attempts renewal after 80% of the ID token's lifetime. If renewal fails, including during a provider outage, Cloud removes the membership at expiry.
