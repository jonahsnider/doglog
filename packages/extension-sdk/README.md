# DogLog Studio extension SDK

Build widgets and log parsers for DogLog Studio with `@team581/doglog-studio-extension`.

- Import React hooks and widget types from `@team581/doglog-studio-extension/widget`.
- Import the log parser API from `@team581/doglog-studio-extension/parser`. The [CSV example](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/csv) runs in the SDK tests without React. Bundle the parser as a self-contained JavaScript module and list it in the manifest under `logParsers`.

Follow [Build a log parser](https://doglog.dev/studio/extensions/log-parsers) to graph a CSV recording or [Build your first widget](https://doglog.dev/studio/extensions) to create an elevator height readout with Vite and React.

- [Drive widgets](https://github.com/jonahsnider/doglog/tree/main/packages/extension-sdk/examples/drive) shows a numeric readout, a graph, swerve modules, and a 3D robot.
- [Manifest and SDK reference](https://doglog.dev/studio/extensions/reference) covers parser detection, typed samples, indexed reads, widget bindings, and playback.
- [Test and share](https://doglog.dev/studio/extensions/publishing) explains how to package an extension and share it with your team.

## Move an existing widget to the extension SDK

Replace `@team581/doglog-studio-widget` in your dependencies with `@team581/doglog-studio-extension`. Change widget imports to `@team581/doglog-studio-extension/widget`, then rebuild your bundle. Keep the extension and widget IDs in your manifest so saved dashboards still find the widget.
