---
title: Extension reference
description: The DogLog Studio extension manifest, package format, log parsers, React hooks, playback controls, and reactive data API.
sidebar:
  label: Manifest and SDK
---

Extensions can supply log parsers and dashboard widgets on the web and desktop. Each widget runs in its own iframe with `sandbox="allow-scripts"`. The iframe has an opaque origin. It can make network requests. The SDK can read entries across open sources, including entries outside the widget's bindings. It has no API for writing to the robot.

## Package format

A `.doglogx` file is a ZIP archive with a static `manifest.json` at its root. It contains all parser bundles and each widget's HTML, scripts, styles, and other assets, including React and the SDK. Paths use forward slashes and are relative to the manifest. Absolute paths, duplicate archive paths, and parent directory segments are invalid. The limits are 4,096 archive entries and 128 MiB of uncompressed data.

On the web, the package loader resolves module imports, stylesheets, images and relative `fetch()` requests in memory. Bundle worker code and avoid relying on `srcset`, complex CSS imports or dynamically constructed asset URLs. Test the packaged widget offline in each target browser.

Studio uses one copy of each extension ID. An active development server takes precedence over a local package, which takes precedence over the team copy.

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

| Field           | Meaning                                                                                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$schema`       | Optional schema URL for editors.                                                                                                                           |
| `id`            | Stable extension ID. Dashboards identify widgets as `extensionId/widgetId`.                                                                                |
| `name`          | Display name.                                                                                                                                              |
| `version`       | Extension version in semantic version format.                                                                                                              |
| `studioVersion` | Exact Studio release targeted by this build. Released builds accept targets from `2026.7.0` through the installed version. Preview builds skip this check. |
| `logParsers`    | Array of log parsers.                                                                                                                                      |
| `widgets`       | Array of dashboard widgets.                                                                                                                                |

A manifest must declare at least one widget or log parser. Widget and parser IDs must be unique within the extension.

Each item in `logParsers` requires an `id`, a display `name`, an `extensions` array with at least one dotted suffix such as `.csv`, and an `entrypoint` path to a self-contained `.js` or `.mjs` file. See the [CSV example](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/csv).

Extension, widget, parser, binding, and option IDs start with an ASCII letter or digit. They can also contain underscores, periods, and hyphens. Names inherited from `Object.prototype` are reserved. Unknown manifest fields are invalid.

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

Each widget requires an `id`, a display `name`, and an `entry` path ending in `.html` or `.htm`. Optional fields are `description`, `icon` (a relative image path), `bindings`, and `options`.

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

### Options and state

- `useOption<T>(id)` returns `[value, setValue]` for a declared option. The value can be `undefined` before the widget connects. Passing `undefined` to the setter clears the override.
- `useWidgetState<T>(initial)` returns `[state, setState]` for JSON data saved with this widget instance. The setter replaces the saved value. The hook returns `initial` until saved state is available.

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

### Appearance and diagnostics

`useTheme()` returns `light` or `dark`. The SDK sets the document's CSS `color-scheme` and copies Studio's color tokens to the root element. Available variables include `--color-background-card`, `--color-text-primary`, `--color-text-secondary`, `--color-border`, and `--color-accent`.

The SDK forwards `console.warn`, `console.error`, uncaught errors, and unhandled promise rejections to Studio.

## Reactive API

The `studio` export exposes atoms for renderers outside React's render loop. `studio.sources`, `studio.timeline`, and `studio.theme` are atoms. `studio.entries(source?)`, `studio.entry(name, source?)`, `studio.binding(id)`, and `studio.bindings(id)` return atoms. The SDK also exports `createAtom` and the `ReadonlyAtom` type.

`studio.value(entry)` and `studio.samples(entry, range?)` accept an entry, name, or atom that selects one. Their `dispose()` methods release the data subscription. The same timeline commands are available on `studio`.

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
