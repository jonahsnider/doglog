# Studio design guide

Studio follows the [Astryx](https://astryx.design) design guidelines (`pnpm exec astryx docs principles`) and Team 581's design guide (the `team581-design` skill from `@team581/astryx-theme`).
This guide lists only the app-wide rules Studio adds to them. Avoid adding rules for things that are obvious or inferred from surrounding code.
Change rules that apply to every Team 581 app in `@team581/astryx-theme` instead.
Keep feature behavior and functionality in `openspec/specs`.

## Components

- Use `useDrawerSwipe` for sliding panels. On phones, use `useDrawerSwipeArea` on the app header and non-pane pages. Mark vertical page scroll containers with `data-page-scroll`. Opt in pane surfaces without competing gestures using `usePaneSidebarSwipe`. Use `useSwipeToOpen` on docked rails. Leave screen edges to the browser or system and keep the buttons as an alternative.
- Put swipes that switch between views on chrome like headers and bars, never on widget content, which keeps its own drags
- Use `MoreMenu` for standalone `…` buttons and `AppActionMenu` when sharing context-menu entries or customizing the trigger's events, focus, or labels. When opening the menu is the row's primary action, use the row itself as the trigger.
- When a submenu replaces its parent menu, label the return action "Back" and omit the parent menu name
- Show settings people can see but not change, like a locked dashboard's widget options, as read-only values (`Selector`'s `isReadOnly`) rather than disabled controls, which fade them until they're hard to read
- Draw trees too big for `TreeList`, which have to be virtualized, like its rows: its compact row, indent, selected and hover fills, chevron, and guide lines (see `src/robot-editor/node-tree-row.tsx`)

### Keyboard shortcuts

- Show keys with `Shortcut` from `@/components/shortcut`, not Astryx's `Kbd`
- In the phone layout, omit shortcut badges and their trailing slot from context and action menus without changing what the keys do
- Define app-wide commands with an icon in `commands` in `src/commands/app-commands.ts`. Reuse these definitions for shortcut handling and wherever the commands are listed
- Put labels and primary desktop shortcuts for commands in the native menu in `src/commands/menu-commands.json`, which Rust and the webview both read
- Label commands in sentence case; only the macOS menu bar uses title case and `…`, which it makes from the label

## Layout and styling

- For a nested utility page, pass `parent` to `UtilityPage` to show Astryx `Breadcrumbs` in the header, as in Settings / Extensions. Leave standalone pages such as the Robot editor outside the Settings hierarchy.
- Separate independent values with spacing. Put short qualifiers in parentheses, like `Xbox Wireless Controller (disconnected)`. Use font weight for emphasis or a secondary text color for supporting details. Avoid bullets (`•`) and middle dots (`·`) as separators. In plain text, use natural phrasing.
- When an icon looks high beside a Studio label, use `iconStyles.inline` from `src/components/icon.stylex.ts` to align it with the lettering. Keep standalone icons centered in their controls.
- The app sits on a darker frame (`--color-background-body`) where panes/pages are cards on it, separated by gaps instead of divider lines
  - Panes are bordered `Card`s, and pages use the same border and shadow
  - The sidebars and timeline sit directly on the frame
  - On macOS with the sidebar collapsed, the top left pane or page is notched around the window controls and title bar buttons, which sit on the frame (see `app-sidebar.css`)
  - A page built around a 3D view lets the view fill the page and floats its panels over it as cards (`--shadow-low`), only as tall as their content
  - In the phone layout, pages and panes fill the screen below the top bar instead, without a gap or rounded corners, reaching the screen's sides in landscape while their content stays out of the safe areas
  - Phone top bar has page navigation, similar to a dashboard's pane tabs
    - Bottom bar has only its controls in one row, like a native media player
    - Controls that are rarely used are put behind a menu to free up space for more important ones
- Text isn't selectable by default, set `userSelect: 'text'` on content people copy, like console messages and table values
- Use `text-wrap: balance` for short empty-state descriptions instead of hard line breaks. Leave confirmation dialogs on default wrapping.
- Fade the end of overflowing sidebar labels, entry names, and pane titles, leaving the start readable even when space is tight
- Use `FadingScrollArea` for scrolling lists in panels and panes. Pass `pinnedHeight` to start the fade below pinned tree rows. For an existing `ScrollableArea`, add `data-scroll-fade` and `ref={scrollFade}`. Keep padding inside the scrolling content so the background and scrollbar stay visible.
- Use `data-scroll-fade="viewport"` when a wrapper would change the layout of a transparent scroller. Set `--scroll-fade-sticky` to the height of any fixed heading. Dialog bodies and command results fade automatically.
- Put legend padding inside the scroll area so it leaves room for swatch buttons and focus rings.
- Keep content that loads after the page from moving what's below it. Show `Skeleton` rows the size of the loaded ones, counted from data the page already has. Cap lists that can grow long with `SettingsGroup`'s `maxHeight`, so they scroll inside their card (see `src/cloud/team-members.tsx`).
- Indent sidebar rows in folders with `SidebarMenuItem`'s `depth`, one `--spacing-3` per level, and leave the rail unindented since it only shows icons
  - Box an expanded top-level folder and its rows with `--color-overlay-hover`, and a nested one the same way while it's hovered, like a browser's tab groups. Keep the rows in one list. Draw one rounded background from the folder heading to the last child so the whole folder fades together as it expands or collapses. Folder rows show a caret instead of an icon and don't fill on hover (`hasHoverFill={false}`). A colored folder's caret, box, and the open dashboard's selected fill in it take its chart series color.
- Lead each run in a list with its badge (`RunBadge` on every platform), then its time, event, and details. Fill the badge with the accent for eliminations, the muted accent for qualifications, and a neutral color for everything else. Group runs by day with headings and spacing, not lines between rows on the web.
- Put a row of colors in a menu with a `colors` menu entry, which keeps the menu's keyboard navigation
- Hide controls and hover marks from captures and video exports with the capture classes in `src/index.css`
- Don't use `:has()` on the root, like `:root:has(x) y`, or in StyleX's `when.ancestor()`
  - Chromium then restyles the whole page each time an element is added, which slows down every update
  - Use a sibling selector or app state instead.
- Import `.stylex.ts` files with relative paths, not the `@/` alias, which StyleX's compiler can't resolve. Type checks pass either way, but the dev server fails

### Native mobile apps

Prioritize quick checks on phones. Keep the current widget, dashboard name, and playback controls in view. Preserve the saved layout so people can return to a wider screen for side-by-side analysis.

- Keep Dashboards, Logs, Cloud, and Settings in one primary navigation control. Use system tabs on iOS and a bottom bar or navigation rail on Android. Within Dashboards, show sources above dashboard choices in a native list. Set sources apart with a card instead of a heading or divider line, and don't repeat the page title as a section heading. With no sources, show Open log and Connect to robot as buttons, with other ways to open a log in a menu beside them. Label the Shared and Local sections only while both can appear. On Android, put Reorder in the app bar menu. It swaps the menus on logs and dashboards for drag handles until the user taps Done. Start phones on the list so people can open a log or switch tabs immediately. Open files, links, and restored live sessions directly. Hide the bottom navigation bar while viewing a dashboard on a phone. Back returns to the list and restores the bar. In wide windows, put that list beside the selected dashboard. Open the entry browser in a separate sheet with search, a timestamp and a scrubber. Check entries in the target pane and apply changes immediately. Keep values beside entry names at standard text sizes and below them at large accessibility sizes. Preserve a full tap target for each row and its menu.
- Show a pane switcher only when the window displays one pane at a time. Keep the dashboard title visible. On both platforms, center the pane switcher below playback with Add pane beside it. Both apps support swipes on the dashboard title and briefly show the layout after switching. In wide windows, keep empty panes and notes in their saved positions. In the viewer menu, show pane actions and keep Undo and Redo together. Put management actions in the Dashboard submenu. Keep Unlock directly accessible. From the dashboard list, open management actions directly. Keep the selected icon even for one pane. Use Add pane as the only compact split control.
- In wide windows with several panes, separate them with gaps over a darker frame and don't show divider handles. Resize panes in the viewer menu starts Resize mode, which draws a handle on each divider, blocks touches to the widgets, and leaves only Undo, Redo, and Done in the toolbar. Highlight every divider that moves with the dragged one. Use Material's drag handle on Android and a capsule on iPad.
- When one widget fills the viewer, omit its header. Show Widget options in the native toolbar only for widgets with settings. Open the existing controls in the renderer. Use pinch to zoom graphs and Reset view to restore the default range. Keep a header on each pane in a split view so people can tell which widget they are changing.
- In landscape on phones, fit playback into one row when space allows to leave more height for the widget. Center the controls on the scrubber. Keep the same full-log track across panes. Color the track by robot mode, place alerts above it and hub shifts below it, and outline the zoomed interval. Keep the iOS grip above the alerts and the Android handle gap inside the mode track. The full height of the scrubber accepts touches. Graphs and histograms keep their time labels without repeating the mode strip. Use a plain ellipsis for Playback options, matching the toolbar on each platform. Show the current speed inside the menu. Keep speed and timeline settings together and omit frame stepping on mobile. Use the same preferences in Settings.
- Use the web app's widget and dashboard icons on both mobile platforms. Keep platform icons for standard controls. Use a magnifying glass for Browse entries on both platforms. When a row has a menu for secondary actions, offer the same actions on long press.
- In wide iPad windows, keep the native tab bar on every page. In landscape, share one row with the dashboard toolbar when the tabs fit between the sidebar and dashboard actions. Show the dashboard name, source names and line styles in the sidebar.
- On compact iPhones, put Search beside Back and keep Edit entries in the dashboard menu so the title fits beside Widget options. On iOS, use Studio's light and dark accents on system surfaces. Let the system manage the split view's sidebar toggle. In compact windows, show one widget at a time inside the canvas. Center a floating capsule of pane icons below playback with a separate Add pane button. Leave resizing to wide windows. Use swipe actions and context menus for organizing entry paths.

## Color

- Use system fonts in both mobile WebViews, including the system monospace font for code and log values. Match the surrounding surface in light and dark mode. Use system colors and neutral widget controls on iOS. Keep visualization palettes and saved series colors independent of appearance.
- Use Material 3 Expressive throughout the native Android app. Use the short navigation bar on phones and the collapsed wide navigation rail on tablets. Let interactive list items handle press and selection states. Keep the Studio palette and use the shared renderer for visualizations.
- Colors Astryx has no token for are CSS variables: series colors, code colors, FRC game colors, and test mode
- Presets are seeds for Astryx's palette generator, see `src/theme/theme-color.ts`
  - Change a seed or a palette stop rather than overriding single tokens
- Make ramps with `shade()` in `src/theme/series-palette.ts`
- An entry keeps its series color in every source. Save the slot with the entry so changing the visualization palette preserves explicit choices.
  - Sources are told apart by line style (`sourceDash()`), shown with `LineSample` in the source list and legends, and labeled only while several are visible

## Motion

In the native apps, use system transitions for navigation and sheets. Keep pane swipes tied to the finger and respect reduced motion when settling on a pane. The rules below apply to web content, including the shared widget renderer.

- Don't use the `prefers-reduced-motion` media query, since users can configure their own overrides to the system setting
  - In CSS and StyleX, multiply durations by `--motion-scale` (ex. `calc(var(--duration-fast) * var(--motion-scale))`)
  - With the motion library, use `duration`, `easing`, and `useMotionTransition()` from `@/lib/motion`
  - Outside React, check `reducesMotion()`
- Import `Dialog` and `AlertDialog` from `@/components/dialog` so the dialog and backdrop fade out together. If a condition removes the dialog from the tree, wrap the condition in `AnimatePresence` so the exit can finish.
- On startup, fade the app in over the app shell (`src/app-shell.tsx`) in `calc(var(--duration-fast-min) * var(--motion-scale))` with `ease-out`, rather than showing it at once
  - The shell's frame and containers match the app's, so only their content appears to fade, even where the desktop app's frame is transparent
  - Astryx's entrance easing does most of its change in the first frame or two, so it looks instant when those frames are slow
- Widgets filled in after their dashboard's panes fade in the same way, so the empty panes don't snap to full widgets
  - 3D scenes also fade in this way once they're first drawn, since loading their models can take a moment longer
- Use `TextMorph` from `@/components/text-morph` for changing counts and short state labels
  - Avoid for values that change quickly or should immediately reflect current state (ex. tooltips on a graph, progress bar percentages)
  - Words change as a unit by default, and numbers roll by place value
  - Use `byLetter` for closely related labels like Save/Saved or Enable/Disable
  - Pass `plugins={[words(), groups(), fade()]}` for addresses and versions so their digits stay together
  - Keep log source labels as plain text with CSS ellipses so completing an import doesn't force layout for text animation
