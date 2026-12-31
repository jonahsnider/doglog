---
title: Handle and request intents
description: Offer an extension command for matching entries in DogLog Studio, and open, visualize or export data with other commands.
sidebar:
  label: Handle and request intents
---

An intent says what to do to a resource, such as visualizing an entry, without naming the command that does it. Declare intents so Studio and other extensions can find your command. Request one to use whichever command fits.

## Offer a command for matching entries

1. Add `intents` to the command in `manifest.json`. This one handles poses logged under `/Drive`.

   ```json
   {
   	"commands": [
   		{
   			"id": "heatmap",
   			"name": "Show heatmap",
   			"entrypoint": "heatmap.js",
   			"contexts": [],
   			"intents": [{ "intent": "visualize", "resource": "entry", "types": ["struct:Pose2d"], "name": "/Drive/*" }]
   		}
   	]
   }
   ```

2. Find the entry from the reference in `trigger.resource`.

   ```ts
   import { defineCommand, resolveResource } from '@team581/doglog-studio-extension/command';

   export default defineCommand({
   	async run(context) {
   		const { trigger } = context;
   		if (trigger.type !== 'intent' || trigger.resource.type !== 'entry') return;
   		const entry = resolveResource(context, trigger.resource);
   		if (!entry) throw new Error('Open the log first.');
   		const { values } = await context.samples(entry);
   		await context.storage.set('heatmap', { name: entry.name, count: values.length });
   		context.openPage({ page: 'heatmap' });
   	},
   });
   ```

3. In **Settings → Manage extensions**, open the development copy's menu and choose **Reconnect**.
4. Open a log and right-click a matching entry. Your command is under **Open with…**. If Studio has no widget for the entry, choose **Visualize** instead.

Set `public` to `true` if other extensions should be able to run the command too.

## Visualize or export from your extension

Check that a command matches before you show a button. Handle the error as well, since the dashboard can be locked or closed.

```jsx
import { entryRef, intents, notify, useEntry } from '@team581/doglog-studio-extension/widget';
import { useEffect, useState } from 'react';

function GraphButton() {
	const entry = useEntry('/Robot/Elevator/Height');
	const [available, setAvailable] = useState(false);
	useEffect(() => {
		setAvailable(false);
		if (!entry) return;
		let current = true;
		intents.canVisualize(entryRef(entry), { widget: 'graph' }).then((matches) => {
			if (current) setAvailable(matches);
		});
		return () => {
			current = false;
		};
	}, [entry]);
	if (!available) return null;
	const show = () => intents.visualize(entryRef(entry), { widget: 'graph' }).catch((error) => notify(error.message));
	return <button onClick={show}>Graph elevator height</button>;
}
```

Leave out `widget` to let Studio pick one. This adds to the dashboard in view, so a page needs another approach, such as `intents.open`.

## Choose between several commands

Studio asks the user when several extensions match an action in its menus. When your code makes the request, you choose.

```ts
import { intents, type ResourceRef } from '@team581/doglog-studio-extension/widget';

async function exportWith(resource: ResourceRef, choose: (names: string[]) => Promise<number>) {
	const matches = await intents.commands('export', resource);
	if (matches.length === 0) return;
	const index = matches.length === 1 ? 0 : await choose(matches.map(({ name }) => name));
	await intents.export(resource, { command: matches[index].id });
}
```

## Define your own intent

Start the name with your extension ID, such as `example.scouting/compare`. Tell other authors which resource it takes and what `args` and result to expect. Studio doesn't check them.

```ts
const result = await intents.run('example.scouting/compare', resource, { args: { team: 581 } });
```

Extensions that handle it declare the same name and set `public: true`. To run one particular command, use [`commands.run`](/studio/extensions/reference#run-commands) with its ID.

See the reference for every [intent field](/studio/extensions/reference#intents) and [request method](/studio/extensions/reference#request-intents).
