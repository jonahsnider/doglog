---
title: Tune a mechanism with live data
description: Connect Studio to a robot or simulator, tune values over NetworkTables, and save a live session.
sidebar:
  label: Live data and tuning
  order: 2
---

Before you start, publish the target and measured values over NetworkTables. Make the setting you want to change [tunable](/reference/tunable-values). For example, to tune an elevator controller, publish its target height, measured height, and proportional gain.

## Connect to NetworkTables

1. For a robot, join its network and enter your team number or IP address in **Settings → Robot connection**. For a simulator, start the simulation on the same computer as Studio.
2. Open the **Sources** menu and check the target shown beside **Connect**. Select **Connect**. If the browser asks for local network access, allow it to reach the robot.
3. Check that the live source shows a connection and that your entries appear in the entry browser.

If the browser blocks the connection, choose **Download** on the [Studio card](/#studio) and connect from the desktop app.

If **Reduce live bandwidth** is on, add the signals you need to the dashboard before the test. Studio receives fewer samples for background entries.

## Tune a mechanism

For the elevator example, tune one gain at a time so you can tell which change affected the response.

1. Open **Tuning**. Drag the gain from the entry browser into the tuning pane and add both heights to the graph beside it.
2. Enter a new gain. Studio shows the pending value beside the applied one. Choose **Discard** to cancel pending edits.
3. Choose **Apply** to send all staged changes together. Compare the time to reach the target and how far the elevator moves past it. The previous value stays visible for the session.
4. Copy the final values into your robot code to keep them after a restart.

If a setting is missing, check its type and topic. The tuning pane accepts numbers, booleans, strings, and arrays of those types under `/Tunables`. Older DogLog releases use `/Tunable`. Studio can't tune values that receive changes on a separate topic.

## Save the test run

Choose **Export as WPILOG** from the live source's menu. You can export while connected or after choosing **Disconnect**. Save your copy before clearing the session or connecting to a different target.
