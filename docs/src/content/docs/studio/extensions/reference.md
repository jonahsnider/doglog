---
title: Extension reference
description: The DogLog Studio extension manifest, package format, aliases, background workers, commands, intents, data processors, log parsers, widgets, pages, and SDK.
sidebar:
  label: Manifest and SDK
---

Extensions can supply entry aliases, background workers, commands, fields, log parsers, data processors, dashboard widgets and pages on the web and desktop. Each widget runs in its own iframe with `sandbox="allow-scripts"`. The SDK can read entries in every visible source, including entries outside the widget's bindings. It has no API for writing to the robot.

Commands, processors, background workers and log parsers each run in an isolated worker without access to the DOM. They can't start other workers. Everything except log parsers can make network requests. Requests come from an opaque origin, so servers must allow `Origin: null`. Browsers can also block HTTP requests when Studio runs over HTTPS.

## Package format

A `.doglogx` file is a ZIP archive with a static `manifest.json` at its root. It contains all background, command, processor and parser bundles and each widget's HTML, scripts, styles, and other assets, including React and the SDK. Paths use forward slashes and are relative to the manifest. Absolute paths, duplicate archive paths, and parent directory segments are invalid. The limits are 4,096 archive entries and 128 MiB of uncompressed data.

On the web, the package loader resolves module imports, stylesheets, images and relative `fetch()` requests in memory. Bundle worker code and avoid relying on `srcset`, complex CSS imports or dynamically constructed asset URLs. Test the packaged widget offline in each target browser.

Studio uses one copy of each extension ID. A connected development server takes precedence, followed by the package installed on this device, a managed copy, then the team copy.

## Manifest

[JSON Schema](/schemas/extension.json) · [Complete example](https://github.com/jonahsnider/doglog/blob/main/packages/extension-sdk/examples/drive/public/manifest.json)

```json
{
	"$schema": "https://doglog.dev/schemas/extension.json",
	"id": "example.drive",
	"name": "Drive widgets",
	"version": "1.0.0",
	"studioVersion": "2026.7.0",
	"widgets": [
		{
			"id": "value",
			"name": "Drive value",
			"entry": "value.html",
			"bindings": {
				"velocity": { "name": "Velocity", "type": "double", "default": "/Robot/Velocity" }
			},
			"options": {
				"units": { "name": "Units", "type": "string", "default": "m/s" }
			}
		}
	]
}
```

| Field           | Meaning                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `$schema`       | Optional schema URL for editors.                                                                                                                                   |
| `id`            | Stable extension ID. Dashboards identify widgets as `extensionId/widgetId`.                                                                                        |
| `name`          | Display name.                                                                                                                                                      |
| `version`       | Extension version in semantic version format.                                                                                                                      |
| `studioVersion` | Exact Studio release targeted by this build. Released builds accept targets from `2026.7.0` through the installed version. Desktop preview builds skip this check. |
| `background`    | One background worker with an `entrypoint` path.                                                                                                                   |
| `commands`      | Array of commands.                                                                                                                                                 |
| `fields`        | Array of [fields](#fields) for the field widget.                                                                                                                   |
| `aliases`       | Object mapping each alias to an ordered list of candidate entry or folder paths.                                                                                   |
| `processors`    | Array of data processors.                                                                                                                                          |
| `logParsers`    | Array of log parsers.                                                                                                                                              |
| `widgets`       | Array of widgets for dashboards and pages.                                                                                                                         |
| `pages`         | Array of [pages](#pages) in Studio's sidebar.                                                                                                                      |

A manifest must declare at least one widget, alias, background worker, command, processor or log parser. Contribution IDs must be unique within the extension.

Each item in `logParsers` requires an `id`, a display `name`, an `extensions` array with at least one dotted suffix such as `.csv`, and an `entrypoint` path to a self-contained `.js` or `.mjs` file. See the [CSV example](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/csv).

Extension, widget, page, command, parser, processor, binding, and option IDs start with an ASCII letter or digit. They can also contain underscores, periods, and hyphens. Names inherited from `Object.prototype` are reserved. Unknown manifest fields are invalid, so a Studio release rejects manifests that use fields added in a later release.

### Entry aliases

Use `aliases` to give the same signal a consistent name across logs. A package that supplies only aliases needs just `manifest.json`.

```json
{
	"aliases": {
		"/Drive/Pose": ["/Swerve/Pose", "/Localization/EstimatedPose"]
	}
}
```

Studio checks the paths in order for each source. If `/Swerve/Pose` exists as an entry or folder, Studio exposes it and its descendants, including struct fields, under `/Drive/Pose`. Otherwise Studio looks for `/Localization/EstimatedPose`. It never combines fields from the two candidates.

Aliases appear in the entry browser and work in widget bindings, formulas, processors and MCP. They share the original samples. Original names remain available and take precedence at matching paths. Aliases can refer to other aliases. Circular references are invalid. Every path starts with `/`.

### Background workers

Set `"background": { "entrypoint": "background.js" }` in the manifest and bundle the worker as a self-contained JavaScript module. Studio automatically starts one worker per active extension in each window, even with no widget open. It keeps running while the window is hidden. Disabling, replacing or removing the extension stops the worker and clears its subscriptions, overlays and annotations. An uncaught error or unhandled promise rejection also stops it until the extension reloads.

```ts
import { defineBackground, studio } from '@team581/doglog-studio-extension/background';

export default defineBackground((initial) => {
	if (initial.liveConnected) studio.notify('Robot connected');
	studio.events.on('liveConnected', () => studio.notify('Robot connected'));
	studio.events.on('sourceOpened', ({ data }) => {
		console.log('Opened', data.name);
	});
});
```

The initial snapshot includes all open `sources`, `liveConnected`, the active `dashboardId` (or `undefined`) and `playback`. Register listeners before awaiting other work. In background workers, `studio.events` delivers subsequent lifecycle changes alongside field clicks and drags. Each listener receives an event with a `data` property.

| Event                               | Data                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `sourceOpened`, `sourceClosed`      | The source, including its ID, type and name. Hiding a source keeps it open. |
| `liveConnected`, `liveDisconnected` | The live source, including when the connection drops and reconnects.        |
| `dashboardChanged`                  | `{ dashboardId }` with the newly active dashboard ID or `undefined`.        |
| `playbackChanged`                   | `{ playback }` with `paused`, `playing` or `following`.                     |

The background entry point exports the [reactive API](#reactive-api) and every SDK function below that isn't a React hook. Use `studio` to subscribe to visible data as it loads. The worker can [read robot configurations and models](#robots), control playback, read and edit dashboards, share dashboard variables, publish annotations and overlays, use private storage and make network requests. It has no DOM, widget bindings or widget settings. Both workers and widgets can call `studio.notify(message)` to show a [notification](#notifications).

### Commands

A command runs in its own worker on web and desktop. It does not require an open widget. Each item in `commands` requires an extension-scoped `id`, a display `name` and an `entrypoint` pointing to a self-contained JavaScript module. The optional `description` explains what the command does.

```json
{
	"id": "inspect",
	"name": "Inspect telemetry",
	"entrypoint": "inspect.js",
	"contexts": ["palette", "entry", "widget", "timeline"],
	"shortcut": "Alt+Shift+I",
	"mcp": true
}
```

`contexts` defaults to `["palette"]`. Entry, widget and timeline commands appear in the matching context menus. Palette commands can suggest a keyboard `shortcut`. `Mod` stands for Command on macOS and Control elsewhere. Existing bindings and user assignments take precedence. In **Keyboard shortcuts**, select **Change** or **Assign** and press a new combination. Backspace clears the binding.

```ts
import { defineCommand } from '@team581/doglog-studio-extension/command';

export default defineCommand({
	async run({ trigger, entries, samples, notify }) {
		const entry =
			trigger.type === 'entry'
				? entries.find((item) => item.name === trigger.name && item.source.id === trigger.source)
				: entries.find((item) => item.kind === 'number');
		if (!entry) return null;
		const count = (await samples(entry)).timestamps.length;
		notify(`${entry.name} has ${count} samples`);
		return { count };
	},
});
```

The context includes the visible `sources`, `entries`, `timeline`, and a `trigger` with these fields.

| `trigger.type`        | Additional fields                                                 |
| --------------------- | ----------------------------------------------------------------- |
| `palette`, `shortcut` | None                                                              |
| `entry`               | `dashboardId`, entry `name` and source ID `source` when available |
| `widget`              | `dashboardId`, `paneId` and `widgetType`                          |
| `timeline`            | `time` in seconds from the displayed timeline start               |
| `mcp`                 | JSON `args` or `null`                                             |
| `command`             | JSON `args` or `null`                                             |
| `intent`              | `intent`, `resource` and JSON `args` or `null`                    |

`samples(entry)` returns a promise for parallel `timestamps` and `values` arrays. `seek(time)` moves the timeline in seconds. `notify(message, options)` shows a [notification](#notifications) and `openPage(target)` opens one of the extension's [pages](#placement-and-navigation). `dashboard(request)` uses the [dashboard API](#dashboard-operations) and `storage` is the extension's [private storage](#private-extension-storage). Commands have 30 seconds to finish. Studio stops a command when its extension becomes unavailable.

Only `mcp: true` exposes a command to the `extension_command_list`, `extension_command_variations` and `extension_command_run` [agent commands](/reference/ai-agent-commands). The command ID is `extensionId/commandId`. The return value must be JSON. Returning nothing gives the agent `null`. Set `contexts` to `[]` for a command that only agents, other extensions or intents run.

Only `public: true` lets other extensions find and run a command, by its ID or by intent. An extension can always run its own commands. `public`, `mcp` and `contexts` don't affect each other.

### Command variations

A command's optional `variations` field specifies a single list of choices. Each choice has an `id` unique within the command, a `name` and an optional `description`. Variation IDs follow the same rules as command IDs.

```json
{
	"id": "alliance",
	"name": "Choose alliance",
	"entrypoint": "alliance.js",
	"variations": [
		{ "id": "blue", "name": "Blue alliance" },
		{ "id": "red", "name": "Red alliance" }
	]
}
```

The palette can find these choices directly. A static list must include at least one choice. For choices that depend on current data, set `"variations": "choices.js"`. This separate module exports a default object with a `run(context)` method that returns the list or a promise for it. An empty list means no choices are available.

Studio runs the provider when the user opens the picker or submenu. The provider receives the original trigger, catalog and timeline. It can request samples, read storage and get the current dashboard. Studio rejects other operations. Providers have network access and a 30-second timeout.

Selecting a choice runs the command's `entrypoint` with `context.variationId` and the original `context.trigger`. Closing the menu cancels the selection. The shortcut always opens the picker, even with one choice.

Command listings flag commands that require a choice with `hasVariations: true`. Use `commands.variations(id, args)` or `intents.variations(intent, resource, options)` to list choices. Pass the selected ID to `commands.run(id, args, { variationId })` or include `variationId` in the intent options. Agents use `extension_command_variations` and pass `variationId` to `extension_command_run`. Use the same arguments for both calls. Studio checks the choices again before running the command.

#### Intents

`intents` lists what a command can do to a resource. Studio uses it to offer the command in an entry's menu and to pick a command when an extension asks for an intent. [Handle and request intents](/studio/extensions/intents) shows both.

```json
{
	"id": "heatmap",
	"name": "Show heatmap",
	"entrypoint": "heatmap.js",
	"contexts": [],
	"public": true,
	"intents": [{ "intent": "visualize", "resource": "entry", "types": ["struct:Pose2d"], "name": "/Drive/*" }]
}
```

| Field      | Meaning                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| `intent`   | `open`, `visualize`, `export` or a custom `namespace/name`.                                                   |
| `resource` | `entry`, `source`, `dashboard`, `pane` or `page`.                                                             |
| `types`    | For entries only. Matches any listed source type, such as `struct:Pose2d`, or decoded kind, such as `number`. |
| `name`     | For entries only. Matches the whole entry name. `*` stands for any characters, including `/`. Case-sensitive. |

Leave out `types` and `name` to match every entry. Studio matches intents from the manifest and doesn't run the command to check. An entry of a type Studio can't decode, such as `raw`, can match, but `samples` returns no values for it.

### Data processors

A processor derives entries, field overlays or timeline annotations from one source. Each item in `processors` declares an `id`, a display `name`, an `entrypoint` pointing to a self-contained JavaScript module, and a nonempty list of unique input names. It must declare at least one of `outputs`, `annotationGroups` and `fieldOverlays`.

```json
{
	"id": "shots",
	"name": "Shots",
	"entrypoint": "shots.js",
	"inputs": ["/Shooter/Fired"],
	"outputs": { "/Analysis/ShotCount": "double" },
	"annotationGroups": ["Shots"]
}
```

Studio creates a separate worker for each matching source when a consumer first reads an output, a declared overlay is enabled or an annotation group is visible. Annotation groups are visible by default. A processor can send data over the network, even when no extension widget is open. It has no access to dashboards or persistent storage. Bundle dependencies, including WebAssembly, into the module.

```ts
import { defineProcessor } from '@team581/doglog-studio-extension/processor';

let count = 0;
let fired = false;

export default defineProcessor({
	process({ time, value }, emitAnnotation) {
		if (value === true && !fired) {
			count++;
			emitAnnotation('Shots', { start: time, label: `Shot ${count}` });
		}
		fired = value === true;
		return { '/Analysis/ShotCount': count };
	},
});
```

Studio calls `process` in timestamp order for recorded and live samples. The sample contains the declared input `name`, the `time` in seconds from the start of this source and the decoded `value`. At equal timestamps, samples follow the order of `inputs`. Studio waits for each call to finish. Return a map of output names to values at that timestamp, or return nothing to skip a sample. Supported types are `double`, `boolean`, `string` and their arrays. The second argument, `emitAnnotation(group, annotation)`, uses the same source clock and requires a declared group. The third argument, `emitOverlay(name, shapes)`, sets the shapes for a declared field overlay at the current sample time. An empty array clears it.

Studio sends up to 1,024 samples at a time and allows 15 seconds for each batch. A timeout, an uncaught error, an undeclared name or an invalid value stops the processor and clears its results.

Inputs can be logged entries, their struct fields or outputs from other processors, including aliases for any of these. Computed entries can't be inputs. Missing inputs, circular dependencies and output name conflicts prevent a processor from running. Studio keeps existing entries when names conflict. Results stay in memory. Seeking reads the results already calculated. Studio reruns the processor when it trims or reorders input history. Network responses can change between runs.

### Log parsers

Export a default `LogParser` from the entrypoint. Import its type or the optional `defineParser` helper from `@team581/doglog-studio-extension/parser`. Bundle all dependencies, including any WebAssembly bytes. Each candidate runs in a fresh worker without network access, persistent storage, or access to other files. Studio skips execution when it cannot verify isolation.

Studio matches suffixes case-insensitively. With no detector, a matching suffix is enough. To distinguish several formats that use the same suffix, implement one of the following.

- `detect(file)` returns a boolean or a promise of one. Studio waits for the complete file.
- `detectPrefix: { bytes, test }` passes up to 1 MiB to `test(prefix)` as a `Uint8Array`. A short recording can yield fewer bytes than requested.

When several parsers accept the file, Studio asks the user to choose. The same parser instance handles detection and parsing. Implement `parse(file, log)` for complete files. Optionally implement `parseStream(stream, log)` for downloads that can start before the file is complete. The stream includes the detection prefix.

Use `log.createEntry(name, type, metadata)` to declare an entry. For example, `log.createEntry("/Drive/Speed", "double", { unit: "m/s" })` returns a handle with two methods.

- `append(timestamp, value)` takes the original source timestamp in seconds.
- `appendBatch({ timestamps, timestampUnit, values })` takes a `Float64Array` of timestamps. Units are `s` (default), `ms`, `us`, or `ns`. Leave submitted buffers unchanged.

For indexed formats, call `log.registerColumn({ name, type, timestamps, read })` for each column. Columns can share a clock. Studio calls `read()` for dashboard entries first. Return the values directly or in a promise. String columns also accept `{ codes, dictionary }`. Optional `ends` arrays give the byte offset after each record for embedded recordings.

Use `log.setRecordingDetails()` to supply missing run details, `log.setProgress()` for a fraction from 0 to 1, and `log.warn()` to report incomplete data. Throw an error if the recording cannot be read. Studio keeps dashboard entries already decoded when a background read fails.

### Widgets

Each widget requires an `id`, a display `name`, and an `entry` path ending in `.html` or `.htm`. Optional fields are `description`, `icon` (a relative image path), `bindings`, `options`, and `pageOnly`. Setting `pageOnly` to `true` keeps the widget out of dashboards. A page must use it.

### Pages

Each page shows one instance of a widget from the same extension in Studio's main area. [Add a page to Studio](/studio/extensions/pages) covers building one.

| Field      | Meaning                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | Required ID, used in the page's address. Changing it breaks existing links and resets the page's saved state.                                      |
| `name`     | Required name for the sidebar, page heading, command palette and window title.                                                                     |
| `widget`   | Required ID of the widget to show.                                                                                                                 |
| `icon`     | [Lucide](https://lucide.dev/icons) icon name, such as `chart-no-axes-combined`. Without a name Studio recognizes, the page uses its widget's icon. |
| `timeline` | Set to `true` to show Studio's timeline below the page while a source is open. Defaults to `false`.                                                |

A page's address is `/extensions/extensionId/pageId`, followed by an optional path and query that belong to the extension. The desktop app also opens `doglog://extensions/extensionId/pageId` links.

Studio keeps a page's widget options and widget state on the device, separate from dashboards. Two pages that show the same widget have separate options and state. Studio loads the page when the user opens it and unloads it when they leave.

Pages have no bindings, so `useBinding` returns `undefined` and `useBindings` returns an empty array. Dashboard variables are unset and ignore writes. The [dashboard API](#dashboard-operations) can only use `create`.

### Bindings

Each key in `bindings` identifies a role. Its value requires a display `name` and a `type`. Studio matches the type against the exact source type (such as `double` or `struct:Pose3d`), a decoded kind, or `any` for any supported entry.

Decoded kinds are `number`, `boolean`, `string`, `struct`, their array forms (`number[]`, `boolean[]`, `string[]`, `struct[]`), and `mechanism2d`.

The optional `default` is a full entry name. The optional `multiple` flag allows more than one entry for that role and defaults to `false`.

### Options

Each key in `options` identifies a control in Studio's widget settings. The ID `extensionState` is reserved. Each option requires a display `name` and a `type`. Its optional `default` uses the same value type as the control.

| Type      | Constraints                                                                                 | Default when omitted       |
| --------- | ------------------------------------------------------------------------------------------- | -------------------------- |
| `string`  | Text                                                                                        | Empty string               |
| `boolean` | `true` or `false`                                                                           | `false`                    |
| `number`  | Optional inclusive `min` and `max`                                                          | Zero clamped to the bounds |
| `color`   | Hex color in `#RRGGBB` format                                                               | `#000000`                  |
| `select`  | Required `choices` array of unique, nonempty strings. The default must appear in the array. | First choice               |

## React API

Import hooks and types from `@team581/doglog-studio-extension/widget`. The SDK connects to Studio when the widget loads. Data can be unavailable on the first render.

### Sources and entries

| Hook                      | Result                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| `useSources()`            | Visible sources. Each has an `id`, `name`, and `type` of `log` or `live`.                |
| `useEntries(source?)`     | Entries in a source. Each has an `id`, `name`, `source`, `type`, `kind`, and `metadata`. |
| `useEntry(name, source?)` | Entry with that full name, or `undefined`.                                               |
| `useBinding(id)`          | First visible entry for a binding, or `undefined`.                                       |
| `useBindings(id)`         | All visible entries for a binding, in order.                                             |

A source can be a `Source` object or its ID. Omitting it selects the first source. Passing an `Entry` object to a data hook preserves its source when multiple logs contain the same name.

### Values and history

Data hooks accept an entry, a full entry name in the first source, or `undefined`. The generic parameter describes the decoded value without validating or converting it.

```tsx
const velocity = useBinding('velocity');
const speed = useValue<number>(velocity);
const samples = useSamples<number>(velocity);
const previous = samples?.valueAt(2.5);
```

| Hook                           | Result                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `useValue<T>(entry)`           | Latest sample at or before the time cursor. Subscribes only to the current value.                           |
| `useSamples<T>(entry, range?)` | Sample history with live updates. An optional range filters the result locally and includes both endpoints. |
| `useValueAt<T>(entry, time)`   | Latest sample at or before `time`. Subscribes to the full history.                                          |

Missing data and lookups before the first sample return `undefined`. A `Samples<T>` object has a `length`, parallel `timestamps` and `values` arrays, and a `valueAt(time)` method. Reading `chunks` gives those columns in batches without flattening the full history.

The SDK exports TypeScript types for `Translation2d`, `Rotation2d`, `Pose2d`, `Transform2d`, their 3D counterparts, `Quaternion`, `ChassisSpeeds`, `SwerveModuleState`, and `SwerveModulePosition`. A module state stores speed in `speed` and the wheel angle in radians in `angle.value`. A 3D pose has `translation` and `rotation.q`, a quaternion with `w`, `x`, `y`, and `z` components.

### Robots

`useRobots()` returns the robots from projects on the device and in the team's Cloud, or `undefined` until Studio reads them. It updates when a project, a model or the user's last picked robot changes. Widgets, pages and background workers can use robots.

| `RobotInfo` field | Meaning                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `name`            | The robot's name, unique in Studio.                                                                         |
| `revision`        | A number that changes when the robot's configuration or models do. Only meaningful in this window.          |
| `isDefault`       | Whether the user picked it last, which Studio's widgets show when they aren't told which robot to show.     |
| `dimensions`      | `length` and `width` in meters, with bumpers.                                                               |
| `hasModel`        | Whether it has a model. Studio draws its drivebase for a robot without one.                                 |
| `mount`           | Transform from the models' coordinates to the robot's.                                                      |
| `parts`           | Moving parts, each a `RobotPart`.                                                                           |
| `devices`         | Names of CAN devices, by bus, then by ID or model and ID.                                                   |
| `error`           | Why Studio can't read the robot's configuration. The other fields have their defaults, except for the name. |

| `RobotPart` field  | Meaning                                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `name`             | The part's name.                                                                                                                 |
| `entry`            | Name of the entry that moves it.                                                                                                 |
| `parent`           | Name of the part it rides on.                                                                                                    |
| `origin`           | Transform of its pivot in the robot's coordinates, where the CAD placed it.                                                      |
| `motion`           | How the entry moves it, a `PartMotion`.                                                                                          |
| `nodes`, `exclude` | Names of its nodes in the robot's model, and of nodes inside them that it leaves out. `undefined` for a part with its own model. |

A `PartMotion` with an `axis` moves the part along `x`, `y` or `z`, or turns it about `roll`, `pitch` or `yaw`. Clamp the entry's value to `min` and `max`, subtract `rest`, then multiply by `ratio`. The result is in `unit`. When `unit` is `undefined`, Studio uses the entry's unit, or meters or radians if it has none.

Without an `axis`, the entry is a `Pose3d` of the part's pivot, in the robot's coordinates or relative to its parent's pivot. `min` and `max` limit it on each axis, in meters and degrees.

`await loadRobotModel(name, part?)` loads the robot's model, or the model of a part that has its own. Studio reads the file on each call, or downloads it from the team's Cloud. The promise rejects if the robot or part has no model, or its file is missing, unreadable or not a binary glTF file.

| `RobotModel` field | Meaning                                                                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data`             | An `ArrayBuffer` with a GLB file, which can use Meshopt compression.                                                                                                       |
| `nodes`            | Nodes to move out of the model, in order. Each has its `index` in the file and the name of its `part`, which is `undefined` for a node that goes back to the robot's body. |

Transforms are arrays of 16 numbers in column-major order, like Three.js's `Matrix4.elements`. Robots use meters, with X forward, Y left and Z up. See [Use your team's robots](/studio/extensions/robots) for a complete example.

### Options and state

- `useOption<T>(id)` returns `[value, setValue]` for a declared option. The value can be `undefined` before the widget connects. Passing `undefined` to the setter clears the override.
- `useWidgetState<T>(initial)` returns `[state, setState]` for JSON data saved with this widget instance. The setter replaces the saved value. The hook returns `initial` until saved state is available.

### Private extension storage

Widgets and background handlers can import `storage` or use `studio.storage`. Commands receive `storage` on their context. The store belongs to the extension ID in the current browser profile or desktop app. It survives reloads and updates. Studio keeps it out of dashboards and team sync. Versions and development builds with the same extension ID share the store.

| Method                          | Result                                                                      |
| ------------------------------- | --------------------------------------------------------------------------- |
| `await storage.get(key)`        | The saved JSON value or `undefined` if the string key is missing.           |
| `await storage.set(key, value)` | Replaces the value. Rejects invalid JSON values and reports storage errors. |
| `await storage.delete(key)`     | Removes the value. A missing key has no effect.                             |

Log parsers and processors can't use this store.

### Dashboard operations

Widgets and background workers call `dashboard(request)` or `studio.dashboard(request)`. Commands call `context.dashboard(request)`. Each call returns a promise for a dashboard snapshot with `id`, `name`, `locked`, `shared`, `focusedPaneId` and `layout`. Studio rejects invalid requests and edits that a lock prevents. The API operates on the dashboard in view, including shared dashboards. It cannot delete, share or unlock dashboards.

| Action   | Parameters                                  | Effect                                                                                                                                      |
| -------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `get`    | None                                        | Inspect the current dashboard.                                                                                                              |
| `create` | Optional `name` and `layout`                | Create and show a local dashboard. The default layout has one empty pane.                                                                   |
| `add`    | `paneId`, optional `direction` and `widget` | Split a pane and focus the new pane. A `row` adds it to the right and a `column` adds it below. The default follows the pane's longer side. |
| `update` | `paneId`, optional `widget` and `size`      | Change the widget or its share of the split. A `null` widget empties the pane.                                                              |
| `move`   | `paneId`, `targetPaneId`, `side`            | Place a pane to the `left`, `right`, `top` or `bottom` of another.                                                                          |
| `focus`  | `paneId`                                    | Focus a pane for keyboard shortcuts.                                                                                                        |
| `close`  | `paneId`                                    | Remove a pane. Closing the last pane leaves an empty pane.                                                                                  |
| `bind`   | `paneId`, `bindings`                        | Append entry bindings to the widget.                                                                                                        |
| `unbind` | `bindingId`                                 | Remove one binding.                                                                                                                         |

A layout is a `pane` with an optional widget or a `split` with a direction and at least two children. At most four panes fit side by side or stacked. An optional `size` between 0 and 1 sets a node's share of its split. Studio assigns IDs. Each widget specifies a `type` and optional `options` with string values. Extension widgets use the type `extensionId/widgetId`. When creating a widget, include `bindings` to select its entries. Use `bind` and `unbind` to change an existing widget's entries. The `DashboardRequest` and `DashboardLayout` types list every field.

```ts
import { dashboard } from '@team581/doglog-studio-extension/widget';

await dashboard({
	action: 'create',
	name: 'Shot review',
	layout: {
		kind: 'split',
		direction: 'row',
		children: [
			{ kind: 'pane', widget: { type: 'graph', bindings: [{ entry: '/Shooter/RPM' }] } },
			{ kind: 'pane', widget: { type: 'field' } },
		],
	},
});
```

Creating a dashboard or closing the calling widget can unload that widget before it receives the reply.

### Dashboard variables

`useDashboardVariable<T>(name)` returns `[value, setValue]`. All extensions on the same dashboard share the name. The value can be any JSON value and starts as `undefined` when unset. The reactive equivalents are `studio.dashboardVariable<T>(name)` and `studio.setDashboardVariable(name, value, options)`.

By default, writes last for the current window session. Pass `{ persist: true }` to the hook or the reactive setter to save changes with the dashboard and share them with collaborators. Studio ignores persistent writes to a locked dashboard. A temporary value overrides the saved value in this window. Setting a temporary value to `undefined` reveals the saved value. A persistent write clears the temporary override and saves the new value, or deletes it for `undefined`.

Commands and processors can't access variables. Dashboard formulas read them as [`Variables.name`](/reference/computed-entries#dashboard-variables).

### Placement and navigation

`usePlacement()` returns where Studio shows the widget, or `undefined` until it connects. The reactive equivalent is `studio.placement`.

| Field   | Meaning                                                                                   |
| ------- | ----------------------------------------------------------------------------------------- |
| `type`  | `pane` in a dashboard or `page` in a page. The fields below are only available in a page. |
| `id`    | Page ID.                                                                                  |
| `path`  | Path within the page. It starts with `/` and stays percent-encoded.                       |
| `query` | Object of query parameters. Every value is a string.                                      |

`navigate(path, { query, replace })` moves within the page showing the widget. It has no effect in a dashboard pane or a background worker, or after the user leaves the page. `openPage({ page, path, query, replace })` opens any of the extension's pages from a widget or background worker. Commands call `context.openPage`. `path` defaults to `/`.

Paths start with `/`. Encode each dynamic segment with `encodeURIComponent` and pass query parameters in `query`. A query parameter can't repeat. Each call adds a step to the browser history unless it repeats the current address or sets `replace` to `true`. Studio rejects unknown pages, invalid paths and opening a page during a video export. Invalid calls from widgets and background workers appear in `extension_diagnostics`.

`events.on('pageChanged', listener)` runs when the path or query changes while the page is open, including with Back and Forward. The event's `data` has the new `id`, `path` and `query`.

### Resources

[Save and share references](/studio/extensions/resources) shows how to use these. Every reference is JSON with a `type`.

| Type        | Fields                                                           |
| ----------- | ---------------------------------------------------------------- |
| `source`    | `kind` and `id`. Recordings can also have `name` and `cloud`.    |
| `entry`     | `source`, a source reference, and `name`.                        |
| `dashboard` | `id`                                                             |
| `pane`      | `dashboardId` and `id`                                           |
| `page`      | `extension` and `page` IDs. `path` and `query` as in `openPage`. |

A source's `kind` is `recording` or `session`. A recording's `id` comes from the log's contents. Its `name` is the file name when the reference was made, and `cloud` is its place in the team's storage. If another log replaces the file there, the reference no longer opens it. A session only resolves in the window it came from, until the source closes. Live data and logs Studio can't identify are always sessions, such as a log whose parser stops reading early.

| Function                             | Result                                                                                        |
| ------------------------------------ | --------------------------------------------------------------------------------------------- |
| `sourceRef(source)`                  | Reference to a source.                                                                        |
| `entryRef(entry)`                    | Reference to an entry of one source.                                                          |
| `resolveResource(catalog, ref)`      | The visible source or entry, or `undefined`. Takes `{ sources, entries }` or command context. |
| `sourceTime(timeline, source, time)` | A displayed time in seconds from the start of the source.                                     |
| `resources.resolve(ref)`             | `resolveResource` with the current sources. Not in commands.                                  |
| `resources.open(ref, { time })`      | Promise that resolves once Studio shows the resource.                                         |
| `resources.link(ref, { time })`      | Promise for a link that opens it on this device. Rejects for sessions.                        |
| `resources.shareLink(ref, { time })` | Promise for a link teammates can open, or `undefined`.                                        |

`time` is in seconds from the start of the source and only applies to sources and entries. Functions and hooks that take a source or an entry also take a reference. Teammates can open logs in the team's storage, synced dashboards and their panes, and pages of the team's extensions.

### Simulators

Widgets, pages, and background workers can import these functions or call them on `studio`. Commands call them on `context`.

- `startSimulator()` starts or restarts a simulator in the desktop app, just like F5. Studio keeps it running when the extension unloads.
- `watchSimulator({ host, port })` connects to a simulator's NetworkTables server on web or desktop. Studio leaves simulator controls alone. You can still tune values.

Both functions return `Promise<void>`. They resolve when Studio accepts the request. Background workers can check `initial.liveConnected` and listen for `liveConnected` and `liveDisconnected` events.

All watch options are optional. `watchSimulator()` connects to `localhost:5810`. Pass a hostname or IP address to use port 5810 on another computer, or pass a port to watch another local simulator. A full HTTP(S) or WebSocket base URL keeps its port and proxy path. An explicit `port` overrides the URL's port.

### Run commands

Widgets, pages and background workers import `commands` or use `studio.commands`. Commands use `context.commands`.

| Method                             | Result                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `list()`                           | Lists each available command with its ID, name, description and optional `hasVariations` flag.        |
| `variations(id, args?)`            | Lists [variations](#command-variations) for these arguments.                                          |
| `run(id, args?, { variationId }?)` | Promise for the command's JSON result, or `null` if it returns nothing. Rejects if the command fails. |

The list has the extension's own commands, other extensions' commands with `public: true`, and `studio.open`, `studio.visualize` and `studio.export`. Studio's three commands take `{ resource }` as their arguments, and `studio.visualize` also takes `widget`. An extension can't run Studio's other commands.

Wait for the commands your command runs. When it finishes, fails or reaches its 30-second limit, Studio stops any that are still running. A command can't run one that is already waiting for it, including itself. In a chain that starts from a dashboard widget, every command can change only that dashboard, and only while it's visible.

### Request intents

Widgets, pages and background workers import `intents` or use `studio.intents`. Commands use `context.intents`. Each method takes a [resource reference](#resources), such as `entryRef(entry)`.

| Method                                                          | Result                                                                                       |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `open(resource, { command })`                                   | Promise that resolves once a command opens the resource.                                     |
| `visualize(resource, { command, widget })`                      | Promise that resolves once a command shows the entry.                                        |
| `export(resource, { command })`                                 | Promise that resolves once a command exports the resource.                                   |
| `variations(intent, resource, { command, widget, args })`       | Lists [variations](#command-variations) for the matching command.                            |
| `run(intent, resource, { command, widget, args, variationId })` | Same for any intent. Passes `args` to an extension's command.                                |
| `canOpen`, `canVisualize`, `canExport`, `canRun`                | Promise for whether a command matches. They take the same resource, and `canRun` the intent. |
| `commands(intent, resource)`                                    | Promise for the matching commands, with Studio's own first.                                  |

Pass `variationId` in the options for `open`, `visualize`, `export` or `run` when the command requires a choice. Requests resolve to the command's JSON result, or `null` for Studio's own commands. Studio's command takes an intent before extensions' commands.

| Intent      | What Studio's command does                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open`      | Shows any resource.                                                                                                                                        |
| `visualize` | Adds an entry to the dashboard in view, in its usual widget. `widget` picks another type, such as `graph` or `extensionId/widgetId`. Entries bind by name. |
| `export`    | Saves live data, or the original log embedded in an entry.                                                                                                 |

If only one extension command matches, Studio runs it. If several match, the request rejects with an error named `AmbiguousIntentError`. Its `commands` lists them, and passing one's `id` as `command` runs it.

A request also rejects if nothing matches or the command fails, for example with a locked dashboard or no dashboard open. The `can` methods don't check for those. A resource that isn't open matches only `open`.

### Notifications

`notify(message, { action })` shows a toast with the extension's name. The optional `action` adds a button that opens one of the extension's pages. It takes a `label` and the same `page`, `path` and `query` as `openPage`. The button can't open a page during a video export. Background workers and commands accept the same arguments.

### Timeline

Times are seconds from the start of Studio's time range. A `TimeRange` has numeric `start` and `end` fields. `useTimeline()` returns the following fields.

| Field          | Meaning                             | Individual hook      |
| -------------- | ----------------------------------- | -------------------- |
| `time`         | Cursor time                         | `useCursorTime()`    |
| `hover`        | Hover time                          | `useHoverTime()`     |
| `range`        | Full time range                     |                      |
| `visibleRange` | Time range shown on graphs          | `useVisibleRange()`  |
| `playback`     | `paused`, `playing`, or `following` |                      |
| `speed`        | Selected playback multiplier        | `usePlaybackSpeed()` |
| `playbackRate` | Effective playback rate             |                      |
| `live`         | Whether a live source is available  |                      |

Times and ranges can be `undefined`. The graph's effective range is `visibleRange ?? range`.

These functions affect the shared Studio timeline.

- `seek(time)`, `play()`, `pause()`, and `goLive()` move the cursor, start playback, pause playback, and follow live data.
- `setPlaybackSpeed(speed)` accepts a positive multiplier.
- `setHoverTime(time)` sets the hover time. Passing `undefined` clears it.
- `setVisibleRange({ start, end })` sets the graph view when `end > start`. Passing `undefined` resets it.

### Timeline annotations

`setAnnotations(group, items, source?)` replaces the calling widget or background worker's annotations for a named group and source. The source must be visible and defaults to the first one. Calls made before a source is available have no effect. Pass an empty array to clear the group. Studio ignores the whole call if any annotation is invalid. The reactive API exposes the same method on `studio`.

```ts
setAnnotations('Shots', [
	{ start: 12.4, label: 'Missed shot', description: 'Flywheel below target', color: '#ed8433' },
	{ start: 12.4, end: 13.1, label: 'Recovery' },
]);
```

Each `TimelineAnnotation` requires a nonempty `label` and a `start` in seconds. An optional `end` at or after the start creates a range. The optional `color` uses `#RRGGBB` and defaults to the accent color. Hovering shows the label and optional `description`. Clicking seeks to the start.

Widgets and background workers use the timeline clock. Processors use seconds from the start of their source. Annotations follow the source when it moves or hides. Studio removes them when the source closes or the producer unloads. **Timeline options → Annotations** toggles each group across all instances of the same extension in the window.

### Field overlays

In a field widget, **Widget options → Field overlays** selects which overlays that widget shows in its 2D and 3D views. Overlays stay hidden until selected. To select them through the [dashboard API](#dashboard-operations), set the field widget's `overlays` option to a JSON array string of keys such as `["example.drive:Shots"]`. Each key is the extension ID, a colon and the overlay name.

`setFieldOverlay(name, shapes)` replaces the shapes the calling widget or background worker published under that name. Pass an empty array to clear them. Studio ignores the whole call if any shape is invalid. `events.on(event, listener)` returns an unsubscribe function. The reactive API exposes `studio.setFieldOverlay` and `studio.events`.

```ts
setFieldOverlay('Shots', [
	{ type: 'point', center: { x: 4, y: 2 }, id: 'shot-1', description: 'First shot', seekTime: 12.4 },
	{ type: 'model', path: 'assets/piece.glb', position: { x: 5, y: 2, z: 1.2 }, yaw: 0.5 },
]);
const unsubscribe = events.on('fieldOverlayClick', ({ data }) => console.log(data.name, data.id, data.x, data.y));
```

Processors declare names in `fieldOverlays` and call `emitOverlay(name, shapes)` to publish frames. The field shows the last frame at or before the cursor for each visible source.

A `FieldPoint` has `x`, `y` and optional elevation `z` in meters, using the field widget's coordinate convention. Each `FieldShape` has a `type` and the corresponding fields below.

| Type              | Fields                                                                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `point`, `circle` | `center` and optional `radius` in meters. Defaults to 0.1 for points and 0.5 for circles.                                                                                                                              |
| `line`, `arrow`   | `from` and `to` points.                                                                                                                                                                                                |
| `path`, `polygon` | `points` with at least two points for paths or three for polygons. Polygon fills use the first point's elevation.                                                                                                      |
| `text`            | `position` and `text`.                                                                                                                                                                                                 |
| `model`           | `position` and a package-relative `path` to a self-contained GLB. Optional `scale` defaults to 1. Optional `yaw`, `pitch` and `roll` use radians and default to zero. The 2D view shows a position and heading marker. |

Optional fields include `opacity` from 0 to 1, a `#RRGGBB` `color` for text, geometry and 2D model markers, and a hover `description`. On click, `seekTime` seeks to a nonnegative time in seconds from the timeline start for widgets and background workers or the source start for processors. Processors receive no pointer events.

In both views, `x` and `y` give the pointer position in meters using the field's coordinate convention. The 3D view projects the pointer onto the field floor.

- `fieldClick` sends `{ name, x, y }` to each selected overlay's publisher when the user clicks the field outside an interactive shape. Publish an empty array to receive the first click before drawing any shapes. Studio waits 350 ms before reporting the click so a double-click can reset the view.
- `fieldOverlayClick` sends `{ name, id, x, y }` only to the publisher of the clicked shape. The shape must have an `id`.
- `fieldOverlayDrag` sends `{ name, id, x, y, phase }` only for shapes with an `id` and `draggable: true`. The phases are `start`, `move` and either `end` or `cancel`. A drag skips clicks and seeks. Call `setFieldOverlay` with updated shapes to move a point or redraw a path.

These overlays only show on the field widgets in dashboards. To draw on a field in your own widget, pass the shapes to [`Field`](/studio/extensions/ui-reference#shapes).

### Fields

Each item in `fields` adds a field to the field widget's **Season** option, ex. one from an older game:

```json
"fields": [
	{
		"id": "2019",
		"name": "2019 Deep Space",
		"length": 16.46,
		"width": 8.23,
		"image": "fields/2019.svg",
		"model": "fields/2019.glb"
	}
]
```

`id`, `name`, `length` and `width` are required, with sizes in meters. An extension can contain only fields. Dashboards save the field as `extensionId:fieldId`. Someone without the extension sees a message that names it instead of the field.

The SDK's `FieldDefinition` type documents every property, the area the image covers, and the coordinates and node names Studio looks for in the model.

### Appearance and diagnostics

`useTheme()` returns `light` or `dark`. The SDK sets the document's CSS `color-scheme` and copies Studio's color tokens to the root element. Available variables include `--color-background-card`, `--color-text-primary`, `--color-text-secondary`, `--color-border`, and `--color-accent`.

In widgets, the SDK forwards `console.warn`, `console.error`, uncaught errors, and unhandled promise rejections to Studio. For commands, processors and background workers, Studio records only the errors that stop them. Agents can read these messages with `extension_diagnostics`.

## Reactive API

The `studio` export exposes atoms for renderers outside React's render loop. `studio.sources`, `studio.timeline`, `studio.theme`, and `studio.placement` are atoms. `studio.entries(source?)`, `studio.entry(name, source?)`, `studio.binding(id)`, and `studio.bindings(id)` return atoms. Background workers have no bindings. The SDK also exports `createAtom` and the `ReadonlyAtom` type.

`studio.value(entry)` and `studio.samples(entry, range?)` accept an entry, name, or atom that selects one. Their `dispose()` methods release the data subscription. The same timeline commands are available on `studio`.

`studio.robots` is an atom with the same robots as [`useRobots()`](#robots). Studio starts reading them when it's first read. `studio.loadRobotModel` loads their models.

```js
import { studio } from '@team581/doglog-studio-extension/widget';

const speed = studio.value(studio.binding('velocity'));
const subscription = speed.subscribe(draw);
draw(speed.get());

function disconnect() {
	subscription.unsubscribe();
	speed.dispose();
}
```
