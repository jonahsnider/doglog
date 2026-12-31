---
title: Save and share references
description: Save references to logs, entries, dashboards and pages from a DogLog Studio extension, then open them or link to them later.
sidebar:
  label: Save and share references
---

A resource reference is plain JSON that points to a log, an entry, a dashboard, a pane or an extension page. Save one to return to a moment in a log, even after its file moves or gets a new name.

To show the same entry from whichever log is open, use a [binding](/studio/extensions/reference#bindings) or look the entry up by name instead.

## Save a moment in a log

Make a reference with `entryRef` or `sourceRef`, and save it with the time from the start of that log. `sourceTime` converts from the displayed timeline, which can hold several logs.

```jsx
import { entryRef, sourceTime, useBinding, useTimeline, useWidgetState } from '@team581/doglog-studio-extension/widget';

function SaveMoment() {
	const entry = useBinding('speed');
	const timeline = useTimeline();
	const [, setSaved] = useWidgetState(null);
	const ref = entry && entryRef(entry);
	if (ref?.source.kind !== 'recording' || timeline.time === undefined) return null;
	const time = sourceTime(timeline, entry.source, timeline.time);
	return <button onClick={() => setSaved({ ref, time })}>Save moment</button>;
}
```

Check for the `recording` kind before you save. Live data and logs that are still loading have the `session` kind, which only works in the current window until the source closes.

## Go back to it

`open` opens the log if it's closed, shows it if it's hidden, and moves the cursor to `time`.

```jsx
import { notify, resources, useWidgetState } from '@team581/doglog-studio-extension/widget';

function OpenMoment() {
	const [saved] = useWidgetState(null);
	if (!saved) return null;
	const open = () => resources.open(saved.ref, { time: saved.time }).catch((error) => notify(error.message));
	return <button onClick={open}>Open moment</button>;
}
```

Studio looks for the log where this device last opened it, then in the team's storage. If it finds neither, `open` rejects and Studio asks the user to choose the file.

To read data without opening anything, pass the reference to `useEntry`, or to `resources.resolve` outside React. Both return `undefined` unless the log is open and visible.

## Link to a resource

- `resources.link(ref, { time })` returns a link for this device. It rejects for the `session` kind.
- `resources.shareLink(ref, { time })` returns a link for teammates, or `undefined` if they couldn't open it.

Offer the share link only when there is one.

```ts
import { resources, type ResourceRef } from '@team581/doglog-studio-extension/widget';

async function shareText(ref: ResourceRef, time: number) {
	const link = await resources.shareLink(ref, { time });
	return link ?? 'Upload this log to your team’s storage to share it.';
}
```

## Use references in a command

Commands get the same functions from `context.resources`. Pass the context to `resolveResource` to find an open source or entry.

```ts
import { defineCommand, entryRef } from '@team581/doglog-studio-extension/command';

export default defineCommand({
	async run(context) {
		const entry = context.entries.find(({ name }) => name === '/Robot/Speed');
		if (entry) await context.storage.set('speed', entryRef(entry));
	},
});
```

A command has 30 seconds to finish. If a large log takes longer to open, Studio still opens it after the command stops.

See the [resource reference](/studio/extensions/reference#resources) for every type and function.
