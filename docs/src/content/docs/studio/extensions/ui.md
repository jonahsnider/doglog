---
title: Show Studio's widgets in an extension
description: Put DogLog Studio's graphs, fields, pickers and other components in your extension's widgets and pages.
sidebar:
  label: Use Studio's widgets
---

Your extension can show Studio's own widgets beside your content. Studio supplies their code when the page opens, so they match the user's version and theme without adding to your package. Start with an extension that has a working React widget, such as the one from [Build your first widget](/studio/extensions).

## Show a graph and a field

Import components from `@team581/doglog-studio-extension/ui`. Each widget fills its container, so give the container a height.

```jsx
import { Field, Graph } from '@team581/doglog-studio-extension/ui';

function MatchReview() {
	return (
		<div style={{ display: 'grid', gridTemplateRows: '1fr 1fr', height: '100vh' }}>
			<Field entries={['/Robot/Pose', { entry: '/Robot/TargetPose', role: 'ghost' }]} />
			<Graph entries={['/Robot/Velocity', { entry: '/Robot/Current', role: 'right' }]} />
		</div>
	);
}
```

An entry name shows that entry from every visible source. To show one source, pass an entry from `useEntry` or `useBinding`.

`Field` and `Robot` show the robot the user picked last. To show another, see [Use your team's robots](/studio/extensions/robots).

The widgets follow Studio's timeline. Clicking the graph moves the cursor, and zooming changes the range that Studio's other graphs show.

## Show a different moment

Set `time` to give a widget its own cursor and `visibleRange` to give it its own range. Both are in seconds from the start of the timeline. Update them in the callbacks, or the widget goes back to the values you pass.

```jsx
import { useState } from 'react';
import { Graph } from '@team581/doglog-studio-extension/ui';

function Autonomous() {
	const [time, setTime] = useState(5);
	const [range, setRange] = useState({ start: 0, end: 15 });
	return (
		<Graph
			entries={['/Robot/Velocity']}
			time={time}
			onTimeChange={setTime}
			visibleRange={range}
			onVisibleRangeChange={setRange}
		/>
	);
}
```

Each widget with its own time or range keeps its own copy of the data it shows. Use a few at a time, and let the rest follow Studio.

## Let the user choose an entry

```jsx
import { useState } from 'react';
import { EntryPicker, ValueDisplay } from '@team581/doglog-studio-extension/ui';

function PoseReadout() {
	const [pose, setPose] = useState();
	return (
		<>
			<EntryPicker label="Pose" types={['struct:Pose2d']} value={pose} onChange={setPose} />
			<ValueDisplay entry={pose} />
		</>
	);
}
```

`onChange` gets `undefined` when the user clears the field. To keep the choice for next time, [save a reference](/studio/extensions/resources) to the entry.

## Match Studio's theme

Studio's components already use the user's theme. For your own elements, use the [theme's CSS variables](/studio/extensions/reference#appearance-and-diagnostics). If you bundle [Astryx](https://www.npmjs.com/package/@astryxdesign/core) components, wrap them in `StudioTheme` to give them Studio's styles.

## Test it

1. Open a log, then show your widget or page in Studio.
2. Move the cursor, play the log, and zoom a graph.
3. Switch between light and dark mode in **Settings**.
4. [Package the extension](/studio/extensions/publishing) and test it again.

See the [UI reference](/studio/extensions/ui-reference) for every component and prop.
