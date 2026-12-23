---
title: Open a CSV recording in Studio
description: Build a parser extension that turns timestamped CSV rows into a drive speed entry you can graph in DogLog Studio.
sidebar:
  label: Build a log parser
---

You'll build a parser for a recorder that saves drive speed in meters per second. You'll need [Studio](https://doglog.studio) on the web or desktop, a text editor, and a way to make a ZIP file.

If a teammate already gave you a `.doglogx` file, [install it](/studio/extensions/publishing#install-or-update-a-package) and skip to [Open the recording](#open-the-recording).

## Make a recording

Save this as `drive.csv`. The first column is the recorder's clock in seconds. The second is drive speed.

```csv
timestamp,speed
45.12,1.5
46,-2
47,0
```

## Tell Studio which files to open

Create a folder called `drive-parser`. Inside it, save this as `manifest.json`.

```json
{
	"$schema": "https://doglog.dev/schemas/extension.json",
	"id": "example.drive-telemetry",
	"name": "Drive telemetry",
	"version": "1.0.0",
	"studioVersion": "2026.7.0",
	"logParsers": [{ "id": "drive", "name": "Drive speed", "extensions": [".csv"], "entrypoint": "drive.js" }]
}
```

Studio will consider this parser for files ending in `.csv`. Other recorders use the same suffix, so we'll check the header before accepting a file.

## Read the rows

Save this as `drive.js` alongside the manifest. The parser reads two numeric columns with no quoted fields.

```js
export default {
	detectPrefix: {
		bytes: 17,
		test(prefix) {
			return new TextDecoder().decode(prefix).split(/\r?\n/)[0] === 'timestamp,speed';
		},
	},
	async parse(file, log) {
		const speed = log.createEntry('/Drive/Speed', 'double', { unit: 'm/s' });
		const lines = (await file.text()).split(/\r?\n/);
		for (let i = 1; i < lines.length; i++) {
			if (!lines[i].trim()) continue;
			const fields = lines[i].split(',');
			if (fields.length !== 2 || fields.some((field) => !field.trim() || !Number.isFinite(Number(field)))) {
				throw new Error(`Expected a timestamp and speed on line ${i + 1}.`);
			}
			speed.append(Number(fields[0]), Number(fields[1]));
		}
	},
};
```

Keep the original timestamps when you call `append`. Studio uses them to line up recordings from the same clock.

## Install the parser

1. Select `manifest.json` and `drive.js` together and compress them into a ZIP file. Open the ZIP and check that both files appear at the top level.
2. Rename the ZIP to `drive.doglogx`.
3. In Studio, open **Settings → Manage extensions → Choose file**, select `drive.doglogx`, and choose **Install**. Look for **Drive speed (.csv)** under **Drive telemetry**.

   ![Drive telemetry installed on this device with Drive speed listed for .csv files](../../../../assets/studio/extension-installed.png)

## Open the recording

1. Drag `drive.csv` into Studio. You can open it on its own or alongside a robot log. If several parsers recognize the file, choose **Drive speed**.
2. Expand **Drive** under **Entries**. At the start of the recording, **Speed** reads **1.5**.
3. Add a **Graph** widget and drag **Speed** onto it. Move the time cursor to the end of the recording. The speed drops to **-2 m/s** and returns to **0**.

   ![The Drive/Speed graph starts at 1.5 m/s, drops to -2 m/s after 0.88 seconds and returns to zero at 1.88 seconds](../../../../assets/studio/extension-drive-speed.png)

If the graph shows **ft/s**, open **Settings → Preferred units** and set **Linear velocity** to **m/s** to match the CSV.

For larger recordings, see the [streaming CSV example](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/csv) and the [parser API](/studio/extensions/reference#log-parsers). To give teammates the same parser, [publish it to your team](/studio/extensions/publishing#publish-to-your-team).
