---
title: Build your first Studio widget
description: Display the elevator height from a sample match in a React widget that follows Studio's time cursor.
sidebar:
  label: Build your first widget
---

You'll build an elevator height readout and watch it change as you move through a match. You'll need Node.js 24 or later, npm, and [DogLog Studio](https://doglog.studio) on the web.

## Create the project

Run these commands in a terminal.

```sh
mkdir elevator-widget
cd elevator-widget
npm init -y
npm install react react-dom @team581/doglog-studio-extension@^1.0.0
npm install -D vite
mkdir public
```

Create `public/manifest.json`. Studio reads this file to list your widget and connect it to the elevator height in the sample log.

```json
{
	"$schema": "https://doglog.dev/schemas/extension.json",
	"id": "example.elevator",
	"name": "Elevator tools",
	"version": "1.0.0",
	"studioVersion": "2026.7.0",
	"widgets": [
		{
			"id": "height",
			"name": "Elevator height",
			"entry": "index.html",
			"bindings": {
				"height": { "name": "Height", "type": "number", "default": "/Robot/Elevator/Height" }
			}
		}
	]
}
```

## Display the current sample

Create `index.html` in the project root.

```html
<!doctype html>
<html lang="en">
	<head>
		<title>Elevator height</title>
	</head>
	<body>
		<div id="root"></div>
		<script type="module" src="./height.jsx"></script>
	</body>
</html>
```

Create `height.jsx` beside it. The key `height` matches the binding in the manifest. The sample log records inches, so divide the value at the time cursor by 12 to display feet.

```jsx
import { useBinding, useValue } from '@team581/doglog-studio-extension/widget';
import { createRoot } from 'react-dom/client';

function Height() {
	const entry = useBinding('height');
	const height = useValue(entry);
	if (!entry) return 'Add a height entry.';
	if (height === undefined) return 'Waiting for a sample…';
	return <strong style={{ font: 'bold 12vw system-ui' }}>{(height / 12).toFixed(2)} ft</strong>;
}

createRoot(document.getElementById('root')).render(<Height />);
```

Create `vite.config.mjs` in the same directory. Relative asset paths keep the built widget portable. The two allowed origins let Studio and its sandboxed widget load files from your computer.

```js
export default {
	base: './',
	server: { cors: { origin: ['https://doglog.studio', 'null'] } },
};
```

## Watch the elevator move

1. Run `npx vite --port 5174 --strictPort` and leave it running.
2. In Studio on the web, open **Settings → Manage extensions**. Under **Development**, enter `http://localhost:5174/manifest.json` and choose **Connect**. Check the URL in the trust prompt and choose **Connect** again. Allow local network access if your browser asks. Look for **Elevator tools** under **Installed**.

   ![Elevator tools labeled Development with the manifest URL on port 5174](../../../assets/studio/extension-connected.png)

3. [Open the sample match](https://doglog.studio/open?url=https%3A%2F%2Fdoglog.dev%2Fdemo%2FFRC_20251109_211045__E2.wpilogxz). Wait for **E2** under **Sources**.
4. Choose **New dashboard**, then choose **Elevator height** under **Add widget**.
5. Drag the time cursor from **2:17** to **2:18**. The height rises to about **3.87 ft**. To check the conversion, search for `Elevator/Height` under **Entries**.

   ![At 2:18, the widget shows 3.87 ft for a logged height of 46.429 inches](../../../assets/studio/extension-elevator.png)

6. Change `toFixed(2)` to `toFixed(1)` in `height.jsx` and save. The same height now reads **3.9 ft**.

Next, [package your widget](/studio/extensions/publishing) or explore the [drive widgets example](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/drive) for a graph, swerve modules, and a 3D robot.
