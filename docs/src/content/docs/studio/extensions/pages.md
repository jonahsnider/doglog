---
title: Add a page to Studio
description: Open an extension widget as a full page in Studio's sidebar, with its own links, history, and saved state.
sidebar:
  label: Add a page
---

An extension page shows one of your widgets on its own, outside any dashboard. It appears in the sidebar below **Logs** and **Cloud** on the web and desktop, even with no log open. Start with an extension that has a working widget, such as the one from [Build your first widget](/studio/extensions).

## Add the page to your manifest

1. Add a `pages` array to `manifest.json`. Set `widget` to the ID of the widget to show.

   ```json
   {
   	"widgets": [{ "id": "analysis", "name": "Match analysis", "entry": "analysis.html", "pageOnly": true }],
   	"pages": [
   		{
   			"id": "review",
   			"name": "Match review",
   			"icon": "chart-no-axes-combined",
   			"widget": "analysis",
   			"timeline": true
   		}
   	]
   }
   ```

2. Pick an `icon` by name from [Lucide](https://lucide.dev/icons).
3. Set `timeline` to `true` if the page follows the time cursor. Studio shows the timeline while a log or live source is open.
4. Set `pageOnly` on the widget if it doesn't make sense in a dashboard pane. Leave it out to offer the widget in both places.
5. In **Settings → Manage extensions**, open the development copy's menu and choose **Reconnect**. Select the page in the sidebar.

## Read data without bindings

Users can't bind entries to a page. Look them up by name, and handle logs that don't have them.

```jsx
import { useEntry, useValue } from '@team581/doglog-studio-extension/widget';

function MatchTime() {
	const entry = useEntry('/Robot/MatchTime');
	const time = useValue(entry);
	if (!entry) return 'Open a match log to see its details.';
	return time === undefined ? 'Waiting for a sample…' : `${time.toFixed(1)} s`;
}
```

If the widget also works in dashboards, use `usePlacement()` to tell the two apart. Its `type` is `pane` or `page`.

## Link to views within the page

Give each view a path so users can bookmark it and use Back and Forward. Studio updates the address when you call `navigate`, and gives your page the new path.

```jsx
import { navigate, usePlacement } from '@team581/doglog-studio-extension/widget';

function Teams() {
	const placement = usePlacement();
	if (placement?.type !== 'page') return null;
	const team = /^\/teams\/(\d+)$/.exec(placement.path)?.[1];
	if (team) return <Team number={team} tab={placement.query.tab ?? 'matches'} />;
	return <button onClick={() => navigate('/teams/254', { query: { tab: 'notes' } })}>Team 254</button>;
}
```

In an extension with the ID `team581.scouting` and a page with the ID `browse`, this button opens `/extensions/team581.scouting/browse/teams/254?tab=notes`. Pass `replace: true` for changes that shouldn't add a step to the history, such as typing in a filter.

Anyone can write a link to your page. Check the path and query before you use them.

## Open the page from elsewhere

Call `openPage` from a widget, a background worker or a command. To let the user choose when to go, add an action to a notification.

```ts
import { defineBackground, studio } from '@team581/doglog-studio-extension/background';

export default defineBackground(() => {
	studio.events.on('sourceOpened', ({ data }) => {
		studio.notify(`${data.name} is ready to review`, {
			action: { label: 'Review match', page: 'review' },
		});
	});
});
```

## Check the page

1. Reload Studio on one of the page's views. Your extension should show the same view.
2. Open the page with no log, then open a log.
3. Go to another page and back. Studio unloads your page when the user leaves, so save anything worth keeping with [`useWidgetState`](/studio/extensions/reference#options-and-state).
4. Right-click the page in the sidebar and choose **Hide from sidebar**. Open it from the command palette, then show it again under **Settings → Manage extensions → Pages**.

See the [page reference](/studio/extensions/reference#pages) for every field and function.
