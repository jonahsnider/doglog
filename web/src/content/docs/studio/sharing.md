---
title: Share a dashboard with your team
description: Edit Studio dashboards together over the robot network or through DogLog Cloud, and share the underlying logs separately.
sidebar:
  label: Sharing dashboards
  order: 3
---

To share during practice, connect everyone to the same robot. To keep working away from the robot, share through DogLog Cloud. Send the log separately if you want everyone to review the same match.

## Share on the robot network

While signed out of Cloud, [connect to the robot](/studio/live#connect-to-networktables) and drag a dashboard into **Shared**. Teammates connected to the same robot can open it there without creating accounts.

Use a real robot for this step. Studio can read simulator data, but it can't share dashboards through a simulator.

## Share through DogLog Cloud

1. Open **Cloud** and sign in. Choose **Create team** or follow an invite link from an existing team.
2. If you created the team, choose **Create invite link** and send it to your teammates.
3. Drag a dashboard into **Shared** or choose **Move to** from its menu and select the shared destination. Signed-in members share with their team.
4. Ask a teammate to open the dashboard from **Shared**. Add an entry to a graph and check that it appears on both devices.

To prevent accidental edits, lock the dashboard. Any team member can unlock it.

## Review the same match

Ask everyone to open the same WPILOG and move to the same timestamp. Each person controls their own timeline. If a graph is empty, check that the log contains the entry names the dashboard uses.

For a single match, send the WPILOG separately and have everyone open it. For a season of logs, connect team storage in **Cloud** and open runs from **Logs**. Use an HTTPS S3-compatible bucket for browser access. SFTP and local network storage need the desktop or iOS app.

See [Studio privacy](/studio/privacy) for what Cloud stores and how shared data is encrypted.
