---
title: Extension UI reference
description: Components, props and types exported by the DogLog Studio extension SDK's UI entry point.
sidebar:
  label: UI components
---

`@team581/doglog-studio-extension/ui` exports React components that Studio draws inside the extension's frame. It requires React 18 or 19. For everything else in the SDK, see the [extension reference](/studio/extensions/reference).

Studio sends a component's code when the page first shows it. If it can't be downloaded, the component shows an error, and tries again the next time it's mounted. Every component accepts `className` and `style`.

Times are in seconds from the start of the timeline.

## Widgets

| Component    | Own props                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Value`      | `entry`, in place of `entries`                                                                                                                    |
| `Graph`      | `angleWrap`                                                                                                                                       |
| `Field`      | `view`, `season`, `coordinates`, `orientation`, `stagedGamePieces`, `fieldBorder`, `fov`, `shapes`, `onFieldClick`, `onShapeClick`, `onShapeDrag` |
| `Robot`      | `robot`, `view`                                                                                                                                   |
| `Swerve`     | `robot`                                                                                                                                           |
| `Histogram`  | None                                                                                                                                              |
| `Table`      | None                                                                                                                                              |
| `Console`    | None. Shows the usual console entries when `entries` is left out.                                                                                 |
| `Controller` | `controller`, `layout`, `axisValues`. Doesn't take `entries`.                                                                                     |
| `Leds`       | `columns`, `order`, `start`, `serpentine`                                                                                                         |
| `Widget`     | `type`, one of the names above in lowercase, and `options`, an object with that widget's own props                                                |

`Field`, `Robot` and `Swerve` show the robot the user picked last in Studio unless you name one. A robot's legend lists the entries that move its parts.

A widget has the height of its container. It scrolls its own content, and its menus and tooltips stay inside the extension's frame.

### Common props

| Prop                   | Type                | Meaning                                                                                                              |
| ---------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `entries`              | `WidgetEntry[]`     | Entries to show, in legend order. Ones the widget doesn't support are ignored.                                       |
| `interactive`          | `boolean`           | Whether the user can click, scroll and focus the widget. Defaults to `true`.                                         |
| `time`                 | `number`            | Shows this time instead of following Studio's cursor.                                                                |
| `onTimeChange`         | `(time) => void`    | Called when the user picks a time in a widget with `time`.                                                           |
| `visibleRange`         | `{ start, end }`    | Shows this range instead of the one Studio's graphs show.                                                            |
| `onVisibleRangeChange` | `(range) => void`   | Called when the user zooms or pans a widget with `visibleRange`.                                                     |
| `onOptionsChange`      | `(options) => void` | Called with every option after the user changes one in the widget. The change lasts until the extension changes one. |

Widgets with `time` or `visibleRange` don't change Studio's.

### `WidgetEntry`

An entry name, an `Entry` or an entry reference, or an object with one of them and how to show it. A name shows that entry from every visible source. The others show one source.

| Field    | Type       | Meaning                                                                                |
| -------- | ---------- | -------------------------------------------------------------------------------------- |
| `entry`  | `EntryRef` | The entry name, `Entry` or entry reference.                                            |
| `role`   | `string`   | How the widget shows it, see [Roles](#roles). Picked from the entry's type by default. |
| `color`  | `number`   | A color from the user's palette, starting at 1.                                        |
| `hidden` | `boolean`  | Starts hidden. The user can show it from the legend.                                   |
| `ghost`  | `boolean`  | Draws a pose on a field as a ghost robot.                                              |
| `robot`  | `string`   | Name of the robot drawn at a pose on a field.                                          |

### Roles

| Widget   | Roles                                                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Graph`  | `left`, `right`, `bands`                                                                                                                                                           |
| `Swerve` | `states`, `positions`, `speeds`, `fieldSpeeds`, `heading`                                                                                                                          |
| `Field`  | `robot`, `ghost`, `point`, `points`, `path`, `camera`, `parts`, `shape`, game pieces (`fuel`, `coral`, `algae`, `note`, `cone`, `cube`), and `side`, `front`, `top` for mechanisms |
| `Robot`  | `parts`, and `side`, `front`, `top` for mechanisms                                                                                                                                 |

An entry only takes the roles its type supports.

### Shapes

`Field` draws `shapes` in its 2D and 3D views. They have the same format as [field overlays](/studio/extensions/reference#field-overlays), so you can pass the same array to both. If any shape is invalid, the field draws none of them. Clicking the field outside an interactive shape calls `onFieldClick({ x, y })`. Clicking a shape with an `id` calls `onShapeClick(id, { x, y })`. Dragging a shape with an `id` and `draggable: true` calls `onShapeDrag({ id, x, y, phase })`. Positions use the field's coordinates in meters. Update `shapes` to move the shape.

```jsx
<Field
	season="2019"
	entries={['/Robot/Pose']}
	shapes={[{ type: 'point', center: { x: 4, y: 2 }, id: 'shot-1', description: 'First shot', seekTime: 12.4 }]}
	onShapeClick={(id) => selectShot(id)}
/>
```

`Field` doesn't show overlays published with `setFieldOverlay` or by processors.

### Options

| Option             | Values                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `angleWrap`        | `off`, `signed` (−180° to 180°) or `positive` (0° to 360°)                                                                            |
| `view`             | `2d` or `3d`                                                                                                                          |
| `robot`            | A robot's name, or `swerve-drivebase` for Studio's drivebase                                                                          |
| `season`           | The field's year, or the ID of one of your extension's [fields](/studio/extensions/reference#fields). Picked from the log by default. |
| `coordinates`      | Where the origin is: `blue-wall` or `center`                                                                                          |
| `orientation`      | `blue-left`, `red-left`, `blue-top` or `red-top`                                                                                      |
| `stagedGamePieces` | `shown` or `hidden`                                                                                                                   |
| `fieldBorder`      | `solid` or `see-through`                                                                                                              |
| `fov`              | Vertical field of view of the 3D camera, from 30 to 90 degrees                                                                        |
| `controller`       | Driver Station port, from 0 to 5                                                                                                      |
| `layout`           | `xbox` or `playstation`                                                                                                               |
| `axisValues`       | `true` to show each axis as a number                                                                                                  |
| `columns`          | Number of columns the LED strip is folded into                                                                                        |
| `order`            | `row` or `column`                                                                                                                     |
| `start`            | The first LED's corner: `upper-left`, `lower-left`, `upper-right` or `lower-right`                                                    |
| `serpentine`       | `true` if the strip turns back at the end of each row or column                                                                       |

## Pickers

Every picker requires `label`. Set `isLabelHidden` to keep it only for screen readers, and `isDisabled` to disable the field.

| Component         | Props                                                                                                                                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EntryPicker`     | `value`, an `EntryRef`, and `onChange(entry)`, which gets `undefined` when it's cleared. `types` limits it to entry types or kinds, `source` to one source. `placeholder` replaces the text of the empty field. |
| `SourcePicker`    | `value`, a `SourceRef` or `undefined`, and `onChange(source)`. Lists visible sources.                                                                                                                           |
| `TimeRangePicker` | `value`, a `{ start, end }`, and `onChange(range)`. Without them, it shows and changes the range Studio's graphs show.                                                                                          |

## Displays

| Component      | Props                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| `EntryIcon`    | `type`, an entry's type such as `double` or `struct:Pose2d`.                                              |
| `ValueDisplay` | `entry`, an `EntryRef`, and an optional `time`. Uses the user's units, and follows the cursor by default. |
| `TimeDisplay`  | An optional `time`. Follows the cursor by default.                                                        |

## `StudioTheme`

Gives the page Studio's fonts and the styles of its components while it's mounted, so [Astryx](https://www.npmjs.com/package/@astryxdesign/core) components in the extension match Studio. Takes `children`. The other components on this page don't need it.
