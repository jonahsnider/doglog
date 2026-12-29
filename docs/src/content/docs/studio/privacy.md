---
title: DogLog Studio privacy policy
description: What data DogLog Studio collects, who receives it, and how long it's kept.
sidebar:
  label: Privacy policy
---

_Effective December 29, 2026_

This policy covers DogLog Studio ("Studio"): the web app at [doglog.studio](https://doglog.studio), the desktop apps, the Android app, and DogLog Cloud ("Cloud"), Studio's optional service for sharing dashboards with a team.
Jonah Snider develops Studio.

Studio doesn't show ads or sell your data.

## Data on your device

Studio keeps these on your device and doesn't send them to us:

- Logs you open and recordings of live robot data
- Local dashboards, settings, recent logs, and the name you set in Settings
- Your Cloud encryption keys

Studio downloads a log you open from a URL directly from that URL's server.
For local sessions, Studio connects to your robot directly over your local network.

## DogLog Relay

[Relay](/studio/relay) lets signed-in teammates view live data from a linked robot. Relay is on by default for linked robots. When a teammate watches, Studio sends live data from the sharing device to the viewer. Viewers can save their own recordings.

Cloud temporarily stores connection details to match teammates and set up the stream. These can include network addresses. If your team uses end-to-end encryption, Studio also encrypts the connection descriptions with your team secret. Teammates can see who's sharing and watching. A direct connection can reveal your public IP address to the other device.

Cloudflare helps devices connect and forwards encrypted traffic if they can't connect directly. Live data stays encrypted between devices on either route. Cloud doesn't store the stream. Cloud counts successful sessions and temporarily keeps random session IDs to avoid counting retries twice.

## Sharing on a robot

Studio sends dashboards you share on a robot to that robot, without using our servers.
Others connected to the robot see those dashboards, which one you're viewing, and your name.
Your name is your Cloud display name if you're signed in, otherwise the name you set in Settings or an anonymous name such as "Anonymous Corgi".

## Cloud accounts

Cloud is optional.
A Cloud account stores:

- **Display name:** shown to your teammates.
- **Sign-in methods:** each passkey's public key and the name of the app that saved it, such as "iCloud Keychain". For Sign in with Apple or Google, only the account ID that Apple or Google provides.
- **Sessions:** one for each device you're signed in on.
- **Public encryption key:** lets teammates share encrypted data with you. The private key stays on your devices.

Cloud doesn't store an email address, phone number, real name, or password.

## Cloud teams

A team stores:

- Its name and settings, such as its team number
- Its members, their roles, and its invite links
- Its shared dashboards and storage credentials. Cloud can read both by default. If your team turns on end-to-end encryption, Studio encrypts both on your device before sending them to Cloud.
- Run details and file paths. Cloud can read these even with end-to-end encryption on. Studio reads logs and videos directly from your team's storage.
- Who is viewing each dashboard, so teammates see each other's avatars. Cloud keeps the last time you left each dashboard, not a history of your views.

Read-only access lets your team browse and download files without changing them in storage. Anyone with the key can read the files it covers. Use a read-only key limited to the files you want to share.

A link to a team's shared dashboard previews the team's name, and nothing else about the dashboard or who shared it.

## Error reports

Studio sends unexpected errors to Sentry so we can fix them.
A report contains the error, where in Studio's code it happened, Studio's version, and your browser and operating system.
If you're signed in to Cloud, it also contains your account and team IDs, but not your display name or team name.
The web app also sends timings for a sample of page loads and navigations.
Cloud reports its own errors to Sentry too, with the name of the Cloud function that failed.

Reports never contain your logs, entry names, dashboard names, or the URLs of logs you open.
Sentry doesn't store your IP address, but stores an approximate location for each report, such as a city.

## Web analytics

The web app counts page views with Cloudflare Web Analytics.
For each page view, it records the page's path, the referring site, your browser, operating system, device type, and country, and how long the page took to load.
A shared dashboard link's path includes the dashboard's ID.
Web Analytics doesn't use cookies or record anything after the `?` in a page's address, such as the URL of a log you open.
The desktop apps don't count page views.

## Cloud analytics

Cloud records events in PostHog so we can see how teams use Cloud.
It records an event when you:

- Create or delete your account
- Use Studio while signed in, at most about once an hour
- Create, join, leave, or delete a team, or remove a member
- Create an invite link
- Share a dashboard with your team, or stop viewing one of your team's dashboards
- Connect or disconnect your team's log storage
- Add or delete runs, or add videos
- Disconnect an agent
- Run a Cloud command through an agent, including Studio's own

Each event contains your account ID, when it happened, and your team's ID if you're on a team.
Events also record whether the change came from Studio, an agent, or your team's own tools through Cloud's API.
Runs added through the API record your team's ID instead of an account ID.

Some events record a little more:

- **Creating an account:** whether you used a passkey, Apple, or Google.
- **Connecting storage:** whether the team uses end-to-end encryption. Without it, also the kind of storage, such as Cloudflare R2 or SFTP.
- **Adding or deleting runs, or adding videos:** how many.
- **Viewing a dashboard:** how long you viewed it, but not which dashboard.
- **Disconnecting an agent:** whether it was connected to your account or to your team.
- **Running a Cloud command:** the command's name, such as `run_list`, how long it took, whether it failed, and the name of the agent's app, such as "Claude". It never contains what the agent sent or got back.

Events never contain your display name, dashboards, storage addresses, bucket names, credentials, or the names of your logs.
Cloud sends them from its own servers, so PostHog doesn't receive your IP address or location.

So we can count accounts and teams, PostHog keeps a profile for each account and team that sends events.
Each profile contains the account or team ID and when it was last active, to the hour.
When you create a team or change its default team number, Cloud sends PostHog a profile update with the team's name and default number, if set.
When you clear the default number, Cloud asks PostHog to remove it from the team's profile.

## Service providers

These providers process data only to run Studio:

- [Convex](https://www.convex.dev/legal/privacy): Cloud's database and sign-in
- [Cloudflare](https://www.cloudflare.com/privacypolicy): the web app, link previews, desktop updates, web analytics, and Relay connectivity
- [Sentry](https://sentry.io/privacy): error reports from Studio and Cloud
- [PostHog](https://posthog.com/privacy): Cloud analytics
- [Apple](https://www.apple.com/legal/privacy) and [Google](https://policies.google.com/privacy): Sign in with Apple and Sign in with Google
- [YouTube](https://policies.google.com/privacy): YouTube videos added to a dashboard, only when a video loads

We don't share data with anyone else unless the law requires it.

## Security

- Every connection to our servers uses HTTPS.
- If your team enables end-to-end encryption, only your team's devices have the keys to decrypt shared dashboards and storage credentials.
- Cloud signs you in with a passkey, Apple, or Google, so it has no passwords to leak.

## Retention and deletion

Cloud keeps your account data until you delete your account.
Deleting it permanently removes your display name, sign-in methods, sessions, and public encryption key from Cloud.
Dashboards you shared belong to your team and stay with it.
Deleting a team permanently removes its dashboards, storage connection, and invite links.

To delete your account, follow [How to delete your DogLog Cloud account](/studio/delete-cloud-account).

Sentry deletes error reports after 30 days.
Cloudflare deletes web analytics after six months.
PostHog deletes Cloud analytics events after two years, including events from deleted accounts.
PostHog keeps account and team profiles after deletion, but their IDs no longer match anything in Cloud.
When you delete a team, Cloud asks PostHog to remove its name and number from the current profile. Past events, including profile updates, can retain those values for up to two years.
Data on your device stays until you remove it, such as by uninstalling Studio or clearing your browser's site data.

## Children

Studio is made for FIRST Robotics Competition teams and isn't directed at children under 13.
It doesn't ask for your age.

## Changes

We post changes to this policy on this page and update its effective date.

## Contact

Email [jonah@jonahsnider.com](mailto:jonah@jonahsnider.com) with questions about this policy or your data.
