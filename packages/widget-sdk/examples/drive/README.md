# Drive widgets

Start with [value.jsx](value.jsx) to see how a widget follows the time cursor. [graph.jsx](graph.jsx) uses the same velocity binding to draw its history. The other two widgets show how to render structured data with SVG and Three.js.

Copy this directory outside the DogLog workspace. With Node.js 24 or later, run the following commands from the copy.

```sh
npm install
npm run dev
```

In Studio, open **Settings → Manage extensions**. Connect to `http://localhost:5174/manifest.json`. Allow local network access if prompted. The development server allows cross-origin requests so the sandbox can load its assets. Keep private files out of the project.

Add one of the following widgets to a dashboard and drag a matching entry onto it.

| Widget            | Entry                        | Display                                                                                                                |
| ----------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Drive value       | Any number                   | Current value with a configurable units label. Changing the label doesn't convert the value.                           |
| Drive graph       | Any number                   | Up to 501 readings across the visible time range, scaled around zero. Short spikes can fall between readings.          |
| Drive modules     | `struct:SwerveModuleState[]` | Four modules in front left, front right, rear left, rear right order. Forward points up. Each line shows signed speed. |
| Drive orientation | `struct:Pose3d`              | A 3D chassis with a gold front edge. The pose quaternion rotates it in place. Requires WebGL 2.                        |

Run `npm run build` to create `drive.doglogx`. Remove the development connection before [installing the package](https://doglog.dev/studio/extensions/publishing).
