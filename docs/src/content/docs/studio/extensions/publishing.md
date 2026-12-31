---
title: Test and share a Studio extension
description: Connect a development server, build a .doglogx file, and publish an extension to your team.
sidebar:
  label: Test and share
---

Team storage holds the compiled archive. Team encryption protects the extension metadata. Anyone who can read the archive in storage can read its contents.

Only connect servers and install packages you trust. Widgets, commands, processors and background workers can send log and live data over the network. Background workers start automatically, even with no widget open. Widgets, commands and background workers can edit the current dashboard, including shared layouts. AI agents connected to Studio can run commands that set `mcp: true`. Log parsers run offline and receive only the recording they read.

## Test a development build

1. Serve your manifest, worker bundles, models and widget files over HTTPS or HTTP on localhost. Allow cross-origin requests from Studio for the manifest, worker bundles and models, and from the sandbox's opaque origin (`Origin: null`) for widget assets. Keep the server local and serve only files you're willing to expose.
2. Open **Settings → Manage extensions** on the web or desktop. Under **Development**, paste the full manifest URL, such as `http://localhost:5174/manifest.json`, and choose **Connect**. Check the URL in the trust prompt and choose **Connect** again. Grant local network access if prompted.
3. For a parser, open a matching file and check its entries and timestamps. Edit the parser bundle and save it. Studio rereads open local files when the bundle changes. Open a file with the same suffix and a different header to check your detector.
4. For a widget, add it to a dashboard. Check it with no log, then open a log and drag a compatible entry onto it. Move the cursor before the first sample and back. Resize the pane and switch Studio's theme.
5. For a page, open it from the sidebar with no log. Reload Studio on one of its views and try Back and Forward.
6. For a command, run it from each place listed in its `contexts`. Studio loads the latest bundle each time.
7. For a processor, open a log with its inputs and graph an output. If it publishes overlays, select them under **Widget options → Field overlays** in a field widget. For aliases, check the new names under **Entries**.
8. After editing the manifest, a processor, a background worker or a model, open the development copy's menu and choose **Reconnect**. If you changed the extension ID, remove the old connection and connect again.

   ![The menu beside Elevator tools in Development offers Reconnect and Remove](../../../../assets/studio/extension-reconnect.png)

## Build a .doglogx file

1. Give your extension a unique ID and update its version in `manifest.json`. Keep the extension ID and all contribution IDs stable across releases.
2. Bundle each parser, processor, command and background worker into its own JavaScript module with its dependencies. The [CSV tutorial](/studio/extensions/log-parsers) uses plain JavaScript and needs no build step.

   For a worker that imports the SDK, use a bundler such as esbuild. If Vite builds your widgets, run this after `vite build`, which empties `dist`.

   ```sh
   npx esbuild src/inspect.ts --bundle --format=esm --outfile=dist/inspect.js
   ```

3. For widgets, bundle React, the SDK, and your assets. With Vite, set `base: './'`, place the manifest in `public/`, and include each widget's HTML file as a build input. See the [multi-page example](https://github.com/jonahsnider/doglog/blob/main/packages/extension-sdk/examples/drive/vite.config.js).
4. Zip the **contents** of the build directory. Check that `manifest.json` sits at the root of the ZIP alongside your entry files. For the [elevator widget](/studio/extensions), run these commands from the project root with the `zip` utility installed. Use a new archive name for each release so old files can't carry over.

```sh
npx vite build
(cd dist && zip -r ../elevator-1.0.0.doglogx .)
```

## Install or update a package

On desktop or in a supported installed web app, open the `.doglogx` file with Studio. Check the extension ID and version before you select **Install** or **Replace**.

You can also install a package from Settings.

1. In **Settings → Manage extensions**, remove any development connection for the same ID. Otherwise, Studio keeps showing the development build.
2. Select **Choose file**, open the `.doglogx` file, and check its ID and version. Select **Install** or **Replace**.
3. Stop your development server. Reopen a sample recording for each parser and check that your widgets, commands and processors still work.

To send someone a copy, choose **Export** from the installed extension's menu and share the file.

## Publish to your team

1. Sign in to your team and connect writable team storage. Use the desktop app if the web app can't reach your storage.
2. Install and test the package locally. Installing it on your device leaves the team's copy unchanged.
3. Open the menu for the copy labeled **This device**. Choose **Publish to team**, check the version, and confirm **Publish**. This replaces any team copy with the same ID. Teammates' Studio apps download the extension automatically and start its background worker.
4. To test the team copy, remove the copy labeled **This device** and any development connection with the same ID, and turn off any **Managed** copy. Removing the **Team** copy takes it away from everyone.

## Recover from a broken extension

Open [Studio with extensions disabled](https://doglog.studio/?disableExtensions) or launch the desktop app with `--disable-extensions`. In **Settings → Manage extensions**, remove the broken copy or connection. Reopen Studio normally. If you also turned on **Disable extensions** in Settings, turn it off to resume loading extensions.
