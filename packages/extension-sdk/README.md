# DogLog Studio extension SDK

Build widgets, pages, background workers, commands, data processors and log parsers for DogLog Studio with `@team581/doglog-studio-extension`.

- Import React hooks and widget types from `@team581/doglog-studio-extension/widget`.
- Import Studio's widgets, pickers and displays from `@team581/doglog-studio-extension/ui` to [show them in your own](https://doglog.dev/studio/extensions/ui).
- [Use your team's robots](https://doglog.dev/studio/extensions/robots) in Studio's widgets or your own Three.js scene with `useRobots` and `loadRobotModel`.
- [Add a page](https://doglog.dev/studio/extensions/pages) to show a widget in Studio's sidebar, outside any dashboard.
- Import `defineBackground` and `studio` from `@team581/doglog-studio-extension/background` to [react to window events](https://doglog.dev/studio/extensions/reference#background-workers) with `studio.events` without opening a widget.
- Import `defineCommand` from `@team581/doglog-studio-extension/command` to [run commands](https://doglog.dev/studio/extensions/reference#commands) from Studio or MCP.
- [Handle and request intents](https://doglog.dev/studio/extensions/intents) to offer a command for matching entries, or to open, visualize and export data with other commands.
- Import `defineProcessor` from `@team581/doglog-studio-extension/processor` to [derive entries, annotations and field overlays](https://doglog.dev/studio/extensions/reference#data-processors) from logs and live data.
- Import the log parser API from `@team581/doglog-studio-extension/parser`. The [CSV example](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/csv) runs in the SDK tests without React. Bundle the parser as a self-contained JavaScript module and list it in the manifest under `logParsers`.

Follow [Build a log parser](https://doglog.dev/studio/extensions/log-parsers) to graph a CSV recording or [Build your first widget](https://doglog.dev/studio/extensions) to create an elevator height readout with Vite and React.

- [Drive widgets](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/drive) shows a numeric readout, a graph, swerve modules, and a 3D robot.
- [Manifest and SDK reference](https://doglog.dev/studio/extensions/reference) covers the manifest, entry aliases, background workers, commands, processors, parsers, widgets, pages, dashboards, storage, and playback.
- [Test and share](https://doglog.dev/studio/extensions/publishing) explains how to package an extension and share it with your team.

## Move an existing widget to the extension SDK

Replace `@team581/doglog-studio-widget` in your dependencies with `@team581/doglog-studio-extension`. Change widget imports to `@team581/doglog-studio-extension/widget`, then rebuild your bundle. Keep the extension and widget IDs in your manifest so saved dashboards still find the widget.
