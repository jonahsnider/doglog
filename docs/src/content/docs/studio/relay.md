---
title: Watch live robot data with DogLog Relay
description: Share a linked robot's live data with teammates over the internet, manage access, and troubleshoot a remote connection.
sidebar:
  label: DogLog Relay
---

Use Relay to follow a practice session from home. One teammate needs a computer with both internet access and a direct connection to the robot. You can also watch from a second device on your own account.

**Before using Relay at a competition**, check the current game manual and event rules for restrictions on internet access, wireless networks, and communication with the robot. Your team is responsible for following those rules. Studio doesn't automatically block Relay at competitions.

## Set up the computer at the robot

1. Open Studio on desktop or the web. Sign in to **Cloud** and [create or join a team](/studio/sharing#share-through-doglog-cloud). Everyone watching must be a member of that team. Guests can't use Relay. If your team uses end-to-end encryption, each device needs the current team secret.
2. [Connect directly to the robot](/studio/live#connect-to-networktables). Check that live entries appear under **Sources**. A dashboard connection alone can't share live data.
3. Open **Cloud → Linked robots**. If the robot isn't listed, choose **Link robot**, name it, and review the confirmation. Linking also lets anyone on the robot network edit your team's shared dashboards.
4. Leave Studio open and the computer awake. Relay is on by default for existing and new links. Any team member can start watching without asking for approval. Studio sends live data for Relay only while someone is watching.

## Watch remotely

1. Open Studio on desktop, the web, or iOS and sign in to the same Cloud team.
2. Under **Sources**, choose **Connect remotely** and select the robot. On iOS, open **Connect** to choose the robot. If it's offline, leave the session open and Studio will wait for a teammate.
3. Open a dashboard or browse the robot's entries. You get the latest values and updates from then on. You can scrub your own timeline and open local logs alongside the live session. Relay is read-only, so you can't tune or control the robot. It doesn't include camera feeds or separate Driver Station diagnostics.
4. Choose **Disconnect** to stop watching and cancel retries. [Export the session](/studio/live#save-the-test-run) before clearing it or switching robots. Your recording contains only the data your device received, including any gaps.

## Manage access and privacy

Check **Cloud → Linked robots** to see who's watching. While someone is watching, open **Relay** in the sharing computer's sidebar to check viewers and upload speed.

- To stop sharing from this device, choose **Pause sharing** in the sidebar or **Settings → Relay**. Pick a duration or **Indefinitely**. The pause applies to all robots on this device, even after a restart. Other devices can still share.
- To stop sharing a robot across the team, open its menu under **Cloud → Linked robots** and choose **Disable Relay for team**. Any member can change this setting. Viewers keep recordings they already received.

Share only with teammates you trust. A direct connection can reveal each device's public IP address to the other teammate. If a direct connection fails, Studio automatically tries a relay server. Live data stays encrypted end to end on both routes. Cloud doesn't store live data or viewing histories.

## Troubleshoot a connection

- **Connect remotely is missing.** Update Studio or try another browser that supports WebRTC data channels. Studio running on the robot can't use Relay.
- **The robot is missing or disabled.** Check that both devices are online and signed in to the same team. Check the link under **Cloud → Linked robots**. If your team wants to share, choose **Enable Relay for team** from the robot's menu.
- **Studio is waiting for a teammate.** Check that the sharing computer still has internet access and receives live data directly from the robot. Choose **Resume sharing** if paused. An iPhone, simulator, or another remote session can't provide the stream.
- **Graphs lag or skip updates.** Check the connection details in the sidebar. Each viewer uses upload bandwidth on the sharing computer. Turn on **Reduce live bandwidth** and add important entries to your dashboard. Either device can limit updates, and viewers can't override the sharing computer's limit.
- **The connection drops.** Leave the session open while Studio retries. It can switch to another teammate sharing the same robot. If both direct and relayed connections fail, check whether your network permits WebRTC traffic.
