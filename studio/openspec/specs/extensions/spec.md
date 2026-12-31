# Extensions Specification

## Purpose

Teams build visualizations for their robots and share them as dashboard widgets. Studio manages the data, settings and dashboard. Authors choose their build tools and supply the rendered page.

## Requirements

### Requirement: Install and manage extensions

Web and desktop Studio SHALL accept a `.doglogx` ZIP with a root `manifest.json` and one or more widgets, aliases, background workers, commands, log parsers or data processors. Extensions MUST declare a stable ID, name, semantic version and exact Studio target. Contribution IDs MUST be unique within their extension. Studio SHALL validate paths, limit extraction and check all referenced files before replacing an installation. Installation SHALL disclose access to logs and network requests.

#### Scenario: Open a widget offline

- **WHEN** a user opens an installed widget without a connection
- **THEN** packaged resources load through relative URLs
- **AND** authors handle failures of any external resources

#### Scenario: Replace an installation

- **GIVEN** a local package with an open widget
- **WHEN** the user confirms a replacement with the same ID, including a downgrade
- **THEN** Studio reloads the widget with the new package and preserves its configuration and playback position
- **AND** the installed archive can be exported without rebuilding it

#### Scenario: Incompatible target

- **WHEN** a target predates the oldest supported Studio version or exceeds the running version
- **THEN** Studio blocks execution and identifies whether the extension or Studio needs an update
- **AND** desktop prereleases skip the version check

### Requirement: Connect a development server

Studio SHALL remember development manifest URLs on localhost or HTTPS, support manual reload and reconnect, and let the server handle source updates. Development, local, managed and team versions SHALL take precedence in that order. Settings SHALL identify the active version and unavailable servers.

#### Scenario: Return to the field

- **GIVEN** a development server and an installed package with the same ID
- **WHEN** Studio restarts offline
- **THEN** Studio keeps the server registration and uses the installed package
- **AND** reconnecting activates the development version on this device only

### Requirement: Use extensions on dashboards

Studio SHALL list each active widget type in the picker and offer compatible widgets when adding entries. A widget MAY declare ordered single or multiple bindings, default paths, an icon, a description and typed options. Studio SHALL provide its usual pane controls, options, duplication and persistence, including per-instance JSON state. New options use defaults. Unrecognized configuration SHALL survive updates. The native phone app, public embeds and Systemcore MUST NOT run extensions.

#### Scenario: Missing extension

- **WHEN** a dashboard refers to an unavailable widget type
- **THEN** Studio shows a placeholder and preserves its bindings and settings
- **AND** installing the matching extension restores the widget without editing the dashboard

### Requirement: Show extension pages

On web and desktop, an extension MAY declare pages that each show one instance of its widgets in the main area. A page MUST declare an ID, a name and a widget, and MAY declare a Lucide icon. Studio SHALL list pages of active extensions in the sidebar and command palette. Pages MUST work without a dashboard or an open source. Studio MUST unload a page when the user leaves it.

#### Scenario: Open a page without a log

- **GIVEN** an extension with a page and no open source
- **WHEN** the user selects the page in the sidebar
- **THEN** its widget fills the page below a header with the page's name and the widget's options
- **AND** its SDK reports that it's shown as a page

#### Scenario: Return to a page

- **GIVEN** a page and a dashboard pane that show the same widget
- **WHEN** the user changes the page's options, leaves and comes back
- **THEN** the page keeps its options and widget state on this device
- **AND** the pane's are unchanged

#### Scenario: A widget only for pages

- **WHEN** an extension limits a widget to its pages
- **THEN** the widget picker, command palette and agents' widget types leave it out

#### Scenario: Use a timeline

- **GIVEN** a page that asks for the timeline
- **WHEN** a source is open
- **THEN** Studio shows the timeline below the page
- **AND** without a source, the page fills that space

#### Scenario: Hide a page

- **WHEN** the user hides a page from its context menu or the Extensions settings
- **THEN** the sidebar leaves it out on this device
- **AND** links and the command palette still open it

#### Scenario: Open a page while extensions load

- **WHEN** Studio starts at a page's address
- **THEN** Studio shows a loading state until installed extensions have loaded, then the page
- **AND** if its extension is off or failed, Studio explains why and links to the Extensions settings
- **AND** if the page doesn't exist, Studio says so

### Requirement: Navigate extension pages

Each page SHALL have a stable address from its extension and page IDs, followed by a path and query that the extension controls. Studio SHALL give the widget changes to both without reloading it. Widgets, commands and background workers SHALL be able to open their own extension's pages, directly or with a button on a notification. Studio MUST reject addresses outside those pages.

#### Scenario: Follow a link within a page

- **GIVEN** a page that lists teams
- **WHEN** its widget navigates to `/teams/254`
- **THEN** the address changes, the widget receives the new path and the user can go back to the list
- **AND** reloading or sharing the address opens the same team

#### Scenario: Navigate after leaving

- **WHEN** the user opens another page while a widget is about to navigate within its own
- **THEN** Studio ignores the widget's request

#### Scenario: Open a notification during a video export

- **GIVEN** a notification with a button that opens a page
- **WHEN** the user presses the button during a video export
- **THEN** Studio keeps the export open and explains why the page didn't open

### Requirement: Connect isolated widget instances

Studio SHALL sandbox each instance separately and establish a dedicated channel with the SDK. Extension code MUST NOT have direct access to Studio's DOM, credentials, native commands or robot writes. A trusted widget MAY inspect available log data and make network requests. The SDK SHALL initialize automatically. Studio SHALL surface fatal errors with a reload action and provide a way to start with all extensions disabled.

#### Scenario: Recover a broken dashboard

- **WHEN** a user launches Studio with extensions disabled
- **THEN** no extension code runs
- **AND** the user can remove a broken extension without losing the dashboard

### Requirement: Read data and control playback

The React widget entry point of the independently versioned extension SDK SHALL expose hooks and read-only reactive values, entry discovery, named bindings, theme, configuration and instance state. Entries retain source identity. Unqualified paths use the primary visible source. Studio SHALL supply decoded values for supported structures and raw bytes where available. Times SHALL be seconds relative to the displayed timeline. Widgets MAY seek, hover and control playback and the visible range.

#### Scenario: Sample a recorded log

- **GIVEN** two entries bound to a widget
- **WHEN** the cursor moves
- **THEN** subscribers see a consistent frame with the last values at or before that time, or undefined before the first sample
- **AND** sampling another time leaves the cursor in place

#### Scenario: Inspect live history

- **WHEN** an extension requests history over a time range
- **THEN** it receives columns of timestamps and original values including intermediate samples between display frames
- **AND** late, appended and trimmed samples update the result
- **AND** hidden widgets suspend delivery and receive current data on return

### Requirement: Publish to a team

Any member SHALL be able to explicitly publish, update or remove an extension using team storage. Cloud SHALL retain one current revision per ID and apply team encryption, membership, revision checks and cache clearing as for robot projects. Dashboard sharing MUST NOT publish packages. Guests MUST NOT receive team packages.

#### Scenario: Review a log offline

- **WHEN** a member publishes an extension
- **THEN** connected members automatically download the validated package for use on personal and shared dashboards
- **AND** the cached package works offline until removed or the user leaves the team or signs out

### Requirement: Manage widgets with agents

Studio SHALL let agents inspect extensions and their pages, register and disconnect development servers, install local packages where file access is available, publish, remove and inspect bounded diagnostics. Existing dashboard commands SHALL accept active custom widget types.

#### Scenario: Debug a widget

- **WHEN** a widget reports an error
- **THEN** an agent can identify the extension and pane and read the reported error

### Requirement: Dashboard variables

Studio SHALL share named JSON values among extensions on the same dashboard. Writes MUST stay local to the window session unless the author explicitly requests persistence. Persistent writes SHALL follow dashboard editing permissions, sync and copy with the dashboard, and clear the local override.

#### Scenario: Compare a temporary selection with a saved value

- **GIVEN** two widgets on one dashboard and a saved target of 100
- **WHEN** one widget temporarily changes the target to 120
- **THEN** both widgets see 120 while collaborators still see 100
- **AND** clearing the temporary value restores 100 in both widgets

### Requirement: Run extension commands

Web and desktop Studio SHALL load an active extension's command bundle on demand in an isolated worker, without requiring a widget. A command MUST declare its ID, name and bundle. Its contexts select the palette by default or any combination of the palette, entry, widget and timeline menus. The worker SHALL receive the invocation context, timeline and visible entry catalog. It MAY request sample histories, seek, show a notification, use the dashboard API and access the network.

#### Scenario: Run a contextual command

- **WHEN** a user runs a command on an entry, a widget or a timeline position
- **THEN** the command receives the entry name and source, widget type and pane ID, or selected time in seconds
- **AND** Studio stops the worker on completion, error, timeout or extension deactivation

### Requirement: Customize extension shortcuts

Palette commands MAY suggest a keyboard shortcut. Studio MUST preserve built-in bindings and user assignments ahead of suggestions. The keyboard shortcuts dialog SHALL let users assign, change and clear bindings on this device.

#### Scenario: Conflicting suggestions

- **GIVEN** two commands suggest the same shortcut
- **WHEN** a user assigns it to the second command
- **THEN** only the second command receives that shortcut
- **AND** both remain available in the palette

### Requirement: Expose commands to agents

Studio MUST restrict agent discovery and invocation to active commands that declare `mcp: true`. Arguments and results MUST be JSON. An omitted argument or result is null.

#### Scenario: A private command

- **WHEN** an agent knows the ID of a command available only in a menu
- **THEN** Studio omits it from the list and rejects direct invocation

### Requirement: Dashboard operations

On web and desktop, extension widgets, commands and background workers SHALL be able to inspect the shown dashboard and create a local dashboard with a complete layout. They MAY add, configure, move, focus or close panes and add or remove bindings on the shown dashboard. Studio MUST apply its usual validation, locking, undo and sync rules. Processors and parsers MUST NOT have access to these operations.

#### Scenario: Generate a dashboard

- **WHEN** a command creates a dashboard with a graph and a field side by side
- **THEN** Studio shows the new dashboard and returns its layout with assigned IDs
- **AND** an invalid layout creates nothing

#### Scenario: Edit the visible dashboard

- **WHEN** a widget adds a pane and the user undoes the edit
- **THEN** Studio restores the previous layout
- **AND** focusing a pane does not add an undo step

#### Scenario: Reject an unavailable edit

- **WHEN** an extension tries to override the dashboard ID, delete or share a dashboard, or change a locked dashboard's layout
- **THEN** Studio rejects the request without modifying any dashboard

### Requirement: Private extension storage

Web and desktop Studio SHALL provide asynchronous get, set and delete operations for JSON values keyed by strings. Widgets, commands and background handlers with the same extension ID MUST share the store across dashboards, reloads and updates on that device. Studio MUST derive the ID from the running extension, reject invalid writes and keep the values out of shared dashboards and Cloud sync. Parsers and processors MUST NOT receive this API.

#### Scenario: Share a preference across extension components

- **WHEN** a command saves a preference and a widget or background handler from the same extension reads it after a reload
- **THEN** it receives the saved value
- **AND** a different extension reading the same key receives its own value or undefined

#### Scenario: Distinguish missing values from JSON null

- **WHEN** a widget saves null and then attempts to overwrite it with a non-JSON value
- **THEN** Studio rejects the write and reading the key still returns null
- **AND** after deletion, reading the key returns undefined

### Requirement: Run a background worker

Web and desktop Studio SHALL start one declared background worker per active extension per window on startup or installation, without requiring a widget. Workers MAY use the network, reactive data subscriptions, playback controls, notifications, dashboards, variables, private storage, annotations and field overlays. Workers MUST NOT access the DOM. Studio SHALL release worker resources on disable, removal, replacement or window close.

#### Scenario: Replace a running extension

- **WHEN** a new version replaces an active extension with a background worker
- **THEN** Studio stops the previous worker and removes its subscriptions, overlays and annotations
- **AND** only the new version can start a worker for that extension

### Requirement: Observe window lifecycle changes

Background workers SHALL receive an initial snapshot of open sources, live connection state, active dashboard and playback state. The SDK SHALL emit subsequent source open and close, live connect and disconnect, active dashboard and playback state changes through Emittery. Studio SHALL continue publishing data to background workers in hidden windows.

#### Scenario: Reconnect a hidden source

- **WHEN** a user hides the live source and it disconnects and reconnects between display frames
- **THEN** the worker receives both connection events in order
- **AND** hiding the source does not emit a close event

### Requirement: Entry aliases

Web and desktop Studio SHALL accept an extension with only a manifest mapping aliases to ordered lists of absolute entry paths. Each source SHALL use the first available entry or folder and expose all descendants, including struct fields. Aliases SHALL share original samples and work in the entry browser, widget bindings, formulas, processors and MCP. Original names SHALL remain available and take precedence. Studio SHALL resolve chains and reject cycles.

#### Scenario: Different log layouts

- **GIVEN** `/Drive` maps to `/Swerve` followed by `/Legacy`
- **WHEN** one log has both folders and another has only `/Legacy`
- **THEN** the first log exposes only the `/Swerve` subtree under `/Drive` and the second exposes the `/Legacy` subtree

#### Scenario: A real field arrives later

- **GIVEN** a live source exposes an alias at `/Drive/Speed`
- **WHEN** a struct schema adds a real field at that path
- **THEN** the field replaces the alias and any downstream alias reads the field
