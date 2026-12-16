# @team581/doglog-studio-embed

Show DogLog Studio's dashboards in your own web app, ex. a match review tool that plays match video. Your app gives Studio its logs, dashboards, and options, and can drive Studio's timeline from its own video player.

## Install

```sh
npm install @team581/doglog-studio-embed
```

## Show Studio in a React app

```tsx
import { StudioEmbedFrame } from '@team581/doglog-studio-embed/react';

export function MatchReview({ logUrl }: { logUrl: string }) {
	return (
		<StudioEmbedFrame
			style={{ height: 600 }}
			sources={[{ id: 'log', url: logUrl }]}
			dashboards={[
				{
					id: 'arm',
					name: 'Arm',
					layout: { kind: 'pane', widget: { type: 'graph', bindings: [{ entry: '/Robot/Arm/Angle' }] } },
				},
			]}
		/>
	);
}
```

The component sends each prop to Studio when it changes. To call a method that has no prop, ex. `applyUpdate()`, pass a ref.

## Show Studio without React

```ts
import { mountStudio } from '@team581/doglog-studio-embed';

const studio = mountStudio(document.querySelector('#studio')!, {
	sources: [{ id: 'log', url: 'https://example.com/qual12.wpilog' }],
	dashboards: [{ id: 'arm', layout: { kind: 'pane', widget: { type: 'graph' } } }],
});
await studio.ready;
```

`mountStudio()` adds an iframe to the element, so give the element a height.

## Sync Studio with your video player

1. Hide Studio's timeline bar and let only your app move the cursor:

   ```ts
   const studio = mountStudio(container, {
   	options: { cursorControl: 'host', timelineBar: 'hidden' },
   	sources: [{ id: 'log', url: logUrl }],
   });
   ```

2. Send the video's playback state when it plays, pauses, seeks, or changes speed, and while it plays. `videoStart` is the log time, in seconds, at the video's first frame, ex. from when the robot was enabled:

   ```ts
   const sendPlayback = () =>
   	void studio.setPlayback({
   		time: videoStart + video.currentTime,
   		playing: !video.paused,
   		rate: video.playbackRate,
   	});
   for (const event of ['play', 'pause', 'seeked', 'ratechange', 'timeupdate']) {
   	video.addEventListener(event, sendPlayback);
   }
   ```

3. Handle your player's shortcuts while Studio has focus. Studio sends you each key it doesn't use:

   ```ts
   studio.on('key', (key) => {
   	if (key.code === 'Space') {
   		void (video.paused ? video.play() : video.pause());
   	}
   });
   ```

To draw your own cursor between messages, call `timeAt()` with the last playback state you sent.

## Show logs from more than one device

List the sources in order. The first source is the time base, and every time is on its clock. Studio lines up the others automatically. If you already know where a source starts, give it an `offset`:

```ts
await studio.setSources([
	{ id: 'rio', url: rioLogUrl },
	{ id: 'canivore', name: 'qual12.hoot', data: hootBlob, offset: 1.25 },
]);
```

Studio reopens only the sources whose URL, name, or data changed.

## Save users' dashboard edits

Set `dashboards: 'editable'` and store the dashboards from each `dashboards` event. Studio saves nothing itself.

```ts
studio.on('dashboards', (dashboards) => saveDashboards(userId, dashboards));
```

Pass the saved dashboards back with `setDashboards()` or the `dashboards` prop. Dashboards Studio sent you don't reset the user's undo history.

## Update Studio

Studio keeps running its loaded version, even offline, until you switch it. When a newer version is ready, Studio sends `updateavailable`. Call `applyUpdate()` when reloading won't interrupt the user. Studio reloads and gets your app's state again.

## Reference

### `mountStudio(container, init)`

`init` takes `options`, `dashboards`, `shownDashboard`, `sources`, `playback`, and `url`, the embed page's URL, `https://doglog.studio/embed/` by default. It returns:

| Member                      | Does                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `iframe`                    | The iframe it added                                                                           |
| `ready`                     | Resolves when Studio first connects. Rejects when Studio refuses, ex. for a version mismatch. |
| `setOptions(options)`       | Replaces every option. Options you leave out use their defaults.                              |
| `setDashboards(dashboards)` | Replaces the dashboards                                                                       |
| `showDashboard(id)`         | Shows a dashboard                                                                             |
| `setSources(sources)`       | Replaces the sources, in order                                                                |
| `setPlayback(playback)`     | Moves the cursor and sets playback                                                            |
| `applyUpdate()`             | Reloads Studio into its newer version                                                         |
| `on(event, listener)`       | Listens for an event. Returns a function that stops listening.                                |
| `destroy()`                 | Removes the iframe and stops listening                                                        |

Calls made before Studio connects wait for it. When the iframe reloads, the package sends your latest state again.

### `StudioEmbedFrame`

Takes `url`, `options`, `dashboards`, `shownDashboard`, `sources`, and `playback` as props, plus `className` and `style` for the iframe's container. Changing `url` mounts a new embed. Its ref is the object `mountStudio()` returns.

### Options

| Option                 | Values                                                                                            | Default      |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ------------ |
| `frameless`            | A single pane fills the dashboard without a header, border, shadow or outer spacing               | `false`      |
| `timelineBar`          | `visible`, `hidden`                                                                               | `visible`    |
| `cursorControl`        | `shared`: users move the cursor too. `host`: only your app does.                                  | `shared`     |
| `dashboards`           | `single`: one dashboard. `predefined`: users switch between yours. `editable`: users change them. | `predefined` |
| `dashboardSwitcher`    | Shows the dashboards in a sidebar                                                                 | `false`      |
| `entryBrowser`         | Shows the log's entries                                                                           | `false`      |
| `theme`                | `light`, `dark`, `system`                                                                         | `system`     |
| `themePreset`          | `doglog`, `match13`, `froglog`, `hoglog`, `neutral`, `frc-colors`, `custom`                       | `doglog`     |
| `themeColor`           | Hex color for `custom`, ex. `#1c1816`                                                             |              |
| `teamNumber`           | Team whose colors `frc-colors` uses                                                               |              |
| `highContrast`         | `boolean`                                                                                         | `false`      |
| `visualizationPalette` | `default`, `protan`, `deutan`, `tritan`                                                           | `default`    |
| `reduceMotion`         | `boolean`                                                                                         | `false`      |
| `naturalScrolling`     | `boolean`                                                                                         | `true`       |
| `timelineAlerts`       | Shows alerts on the timeline                                                                      | `true`       |
| `timelineCompress`     | Skips idle time on the timeline                                                                   | `true`       |
| `timelineShifts`       | Shows active hub shifts on the timeline                                                           | `true`       |

### Events

| Event             | React prop           | Data                                                                                           |
| ----------------- | -------------------- | ---------------------------------------------------------------------------------------------- |
| `playback`        | `onPlaybackChange`   | Playback state, after the user moves the cursor or plays. Only with `cursorControl: 'shared'`. |
| `timerange`       | `onTimeRangeChange`  | `{ start, end }` of the time base in seconds, or `null` without data                           |
| `source`          | `onSourceChange`     | `{ id, status }`, with `progress` while `loading` and `error` on `error`                       |
| `dashboards`      | `onDashboardsChange` | Every dashboard, after a user's change. Only with `dashboards: 'editable'`.                    |
| `dashboard`       | `onDashboardShown`   | `{ id }` of the shown dashboard                                                                |
| `key`             | `onKey`              | A key Studio didn't use: `key`, `code`, and modifier flags                                     |
| `updateavailable` | `onUpdateAvailable`  |                                                                                                |
| `reconnect`       | `onReconnect`        | Studio reloaded and got your state again                                                       |
| `error`           | `onError`            | `{ message }` when Studio refuses to connect                                                   |

### Sources

| Field    | Value                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------- |
| `id`     | Your ID for the source                                                                          |
| `url`    | HTTP(S) URL of a `.wpilog`, `.wpilogxz`, or `.hoot` file                                        |
| `data`   | The file as a `Blob` or `ArrayBuffer`, instead of `url`, ex. for logs behind your app's sign-in |
| `name`   | The file's name with its extension. Required with `data`.                                       |
| `offset` | Seconds after the time base that this source starts                                             |

### Times and playback

Every time is in seconds on the time base's clock: its log's timestamps divided by 1,000,000. Playback state is `{ time, playing, rate }`, where `rate` 1 is real time. Send it on every change and seek, and at least every 500 ms while playing.

`timeAt(playback, at, now)` returns the cursor's time at `now`, for playback sent or received at `at`. Both are in milliseconds from `performance.now()`.

### Dashboards

A dashboard has an `id`, an optional `name`, an optional `locked`, and a `layout`. A locked dashboard can't be changed until the user unlocks it. A layout is a pane, `{ kind: 'pane', widget }`, or a split, `{ kind: 'split', direction: 'row' | 'column', children }`. Panes and splits take an optional `size`. A widget has a `type`, ex. `graph`, `field`, or `swerve`, plus `options` and `bindings`. These match the layouts Studio's agent commands take. Notepads aren't available in embeds.

### Protocol

Use the protocol directly to embed Studio without this package. Its types are in `src/protocol.ts`.

1. Show `https://doglog.studio/embed/` in an iframe.
2. Studio posts `{ tag: 'doglog-studio-embed', type: 'ready' }` to the parent window when it loads, and again after each reload.
3. Reply by posting `{ tag: 'doglog-studio-embed', type: 'connect', version: 1 }` to the iframe's window, transferring a `MessagePort`.
4. Studio replies on the port with `{ type: 'connected' }` or `{ type: 'refused', error }`.
5. Send commands on the port as `{ type: 'command', id, command, input }`. Studio replies with `{ type: 'reply', id, ok, result }` or `{ type: 'reply', id, ok: false, error }`, and sends events as `{ type: 'event', event, data }`.

| Command           | Input                                                     |
| ----------------- | --------------------------------------------------------- |
| `options_update`  | Options                                                   |
| `dashboards_set`  | `{ dashboards }`                                          |
| `dashboard_show`  | `{ id }`                                                  |
| `source_create`   | A source                                                  |
| `source_update`   | `{ id, offset }`, with `null` to line it up automatically |
| `source_delete`   | `{ id }`                                                  |
| `source_order`    | `{ ids }`                                                 |
| `timeline_update` | Playback state                                            |
| `update_apply`    | `{}`                                                      |

After a reload, Studio has none of your state, so send it again.

### Versions

The package's major version is the protocol's version. Studio refuses to connect to a package with a different major version.
