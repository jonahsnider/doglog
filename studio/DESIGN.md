# Studio design guide

Before proposing changes to this guide, read [Maintaining the design guide](MAINTAINING-DESIGN.md).

For web and desktop, start with [Astryx](https://astryx.design) (`pnpm exec astryx docs principles`) and the `team581-design` skill.
Change rules shared by all Team 581 apps in `@team581/astryx-theme`.

## Across platforms

- Keep an entry's series color consistent across sources. Save its palette slot so explicit choices survive palette changes. Distinguish sources by line style.
- Reserve widget content for the widget's own gestures. Put swipes that switch views on headers or bars. Leave screen edges to the system or browser and keep buttons available.
- Show settings people can inspect but can't change as read-only values. Disabled controls make the values hard to read.
- Separate independent values with space and put short qualifiers in parentheses. Avoid bullets and middle dots as separators.

## Native mobile apps

- Use native controls, icons and transitions for standard actions and navigation. Follow the Human Interface Guidelines on iOS and Material 3 Expressive on Android. Use Studio's dashboard and widget icons on both platforms.
- On phones, prioritize quick checks. Keep the dashboard name, current widget and playback controls visible. Preserve the saved layout for wider screens.
- If a row has a menu, offer the same actions on long press.
- Match the shared renderer's fonts and background to the native app, including the system monospace font for code and log values. Keep visualization colors independent of light and dark mode.

## Web and desktop

### Layout

- Place pages and panes on bordered cards separated by gaps over a darker frame (`--color-background-body`). Sidebars and the timeline sit directly on the frame.
- On phones, extend pages and panes to the screen edges below the top bar. Keep content inside the safe areas. Put navigation at the top and frequent controls in one row at the bottom.
- Fade overflowing sidebar labels, entry names and pane titles at the end. Use `FadingScrollArea` for lists in panels and panes. Keep pinned rows and scrollbars outside the fade.
- Enable text selection with `userSelect: 'text'` for content people copy, such as console messages and table values.
- Hide controls and hover marks in captures and video exports with the capture classes in `src/index.css`.
- Avoid `:has()` on the root, including through StyleX's `when.ancestor()`. It can trigger a full-page restyle on every update.

### Components and commands

- Use `MoreMenu` for standalone ellipsis buttons and `AppActionMenu` for custom triggers or shared context menu actions. When opening a menu is a row's primary action, make the whole row the trigger.
- When a submenu replaces its parent, label the return action "Back".
- Define app-wide commands and icons in `src/commands/app-commands.ts`. For commands in the native menu, share labels and primary shortcuts through `src/commands/menu-commands.json`. Write labels in sentence case. The macOS menu bar applies title case and adds ellipses.
- Display keys with `Shortcut`. On phones, omit shortcut badges and their space in menus while keeping the shortcuts active.

### Color

- Adjust theme seeds or palette stops in `src/theme` to change presets. Use CSS variables for colors Astryx lacks, such as series and game colors. Build ramps with `shade()` in `src/theme/series-palette.ts`.

### Motion

These rules also apply to the shared widget renderer.

- Respect Studio's reduced motion override. Multiply CSS and StyleX durations by `--motion-scale`. For Motion, use `duration`, `easing` and `useMotionTransition()` from `@/lib/motion`. Outside React, check `reducesMotion()`.
- Fade the app in over its shell and widgets over their empty panes once they're ready to draw. Use `--duration-fast-min` with `ease-out`.
- Import `Dialog` and `AlertDialog` from `@/components/dialog` so the dialog and backdrop fade out together.
- Use `TextMorph` for changing counts and short status labels. Show rapidly changing values and direct feedback immediately.
