---
title: Test and share a widget extension
description: Connect a development server, build a .doglogx file, and publish an extension to your team.
sidebar:
  label: Test and share
---

Team storage holds the compiled archive. Team encryption protects the extension metadata. Anyone who can read the archive in storage can read its contents.

Only connect servers and install packages you trust. An extension can read open logs and live data and send them over the network, even if you haven't bound those entries to a widget.

## Test a development build

1. Serve your manifest and widget files over HTTPS or HTTP on localhost. Allow cross-origin requests from Studio for the manifest and from the sandbox's opaque origin (`Origin: null`) for widget assets. Keep the server local and serve only files you're willing to expose.
2. Open **Settings → Manage extensions** on the web or desktop. Under **Development**, paste the full manifest URL, such as `http://localhost:5174/manifest.json`, and choose **Connect**. Grant local network access if prompted.
3. Add your widget to a dashboard. Check it with no log, then open a log and drag a compatible entry onto it. Move the cursor before the first sample and back. Resize the pane and switch Studio's theme.
4. After editing the manifest, open the development copy's menu and choose **Reconnect**. If you changed the extension ID, remove the old connection and connect again.

## Build a .doglogx file

1. Give your extension a unique ID and update its version in `manifest.json`. Keep the extension and widget IDs stable across releases so saved dashboards can find them.
2. Bundle React, the SDK, and your assets. With Vite, set `base: './'`, place the manifest in `public/`, and include each widget's HTML file as a build input. See the [multi-page example](https://github.com/jonahsnider/doglog/blob/main/packages/widget-sdk/examples/drive/vite.config.js).
3. Zip the **contents** of the build directory. Check that `manifest.json` sits at the root of the ZIP alongside your entry files. For the [elevator widget](/studio/extensions), run these commands from the project root with the `zip` utility installed. Use a new archive name for each release so old files can't carry over.

```sh
npx vite build
(cd dist && zip -r ../elevator-1.0.0.doglogx .)
```

## Install or update a package

On desktop or in a supported installed web app, open the `.doglogx` file with Studio. Check the extension ID and version before you select **Install** or **Replace**.

You can also install a package from Settings.

1. In **Settings → Manage extensions**, remove any development connection for the same ID. Otherwise, Studio keeps showing the development build.
2. Select **Choose file**, open the `.doglogx` file, and check its ID and version. Select **Install** or **Replace**.
3. Stop your development server and reopen the dashboard. Check that every widget still loads.

To send someone a copy, choose **Export** from the installed extension's menu and share the file.

## Publish to your team

1. Sign in to your team and connect writable team storage. Use the desktop app if the web app can't reach your storage.
2. Install and test the package locally. Installing it on your device leaves the team's copy unchanged.
3. Open the menu for the copy labeled **This device**. Choose **Publish to team**, check the version, and confirm **Publish**. This replaces any team copy with the same ID.
4. To test the team copy, remove the copy labeled **This device**. Removing the **Team** copy takes it away from everyone.

## Recover from a broken extension

Open [Studio with extensions disabled](https://doglog.studio/?disableExtensions) or launch the desktop app with `--disable-extensions`. In **Settings → Manage extensions**, remove the broken copy or connection. Reopen Studio normally. If you also turned on **Disable extensions** in Settings, turn it off to resume loading widgets.
