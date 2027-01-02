# Extensions Specification

## Purpose

Teams build visualizations for their robots and share them as dashboard widgets. Studio manages the data, settings and dashboard. Authors choose their build tools and supply the rendered page.

## Requirements

### Requirement: Install and manage extensions

Web and desktop Studio SHALL accept a `.doglogx` ZIP with a root `manifest.json` and one or more widgets, aliases, background workers, commands, log parsers or data processors. Extensions MUST declare a stable ID, name, semantic version and exact Studio target. Contribution IDs MUST be unique within their extension. Studio SHALL validate paths, limit extraction and check all referenced files before replacing an installation.

#### Scenario: Open a widget offline

- **WHEN** a user opens an installed widget without a connection
- **THEN** packaged resources load through relative URLs
- **AND** authors handle failures of any external resources

#### Scenario: Replace an installation

- **GIVEN** a local package with an open widget
- **WHEN** the user opens a package with the same ID, including a downgrade
- **THEN** the prompt says it replaces the copy on this device and that the previous package can be reinstalled
- **WHEN** the user confirms
- **THEN** Studio reloads the widget with the new package and preserves its configuration and playback position
- **AND** the installed archive can be exported without rebuilding it

#### Scenario: Incompatible target

- **WHEN** a target predates the oldest supported Studio version or exceeds the running version
- **THEN** Studio blocks execution and identifies whether the extension or Studio needs an update
- **AND** desktop prereleases skip the version check

### Requirement: Confirm extension changes

Studio's interface SHALL ask users to confirm before they install, replace or publish an extension, or connect a development server. Agent commands skip this prompt. The prompt SHALL identify the extension or server and say whether the change affects this device or everyone on the team. When a change replaces a version, the prompt MUST say so and explain how to go back. Prompts SHALL describe the change without security warnings about what extensions can access.

#### Scenario: Install a background worker

- **WHEN** a user opens a package that only has a background worker
- **THEN** the prompt says that Studio will install it on this device
- **AND** nothing runs until the user confirms

#### Scenario: Publish an extension for the first time

- **GIVEN** a local extension that the team doesn't have
- **WHEN** a member chooses to publish it
- **THEN** the prompt says that everyone on the team will get it automatically on the web and desktop

#### Scenario: Update a team extension

- **GIVEN** a team extension and a newer local copy with the same ID
- **WHEN** a member chooses to publish the local copy
- **THEN** the prompt says which version it replaces for everyone on the team
- **AND** it says that the previous package can be installed and published again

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
- **AND** the Extensions settings mention the command palette only outside the phone layout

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

Studio SHALL sandbox each instance separately and establish a dedicated channel with the SDK. Extension code MUST NOT have direct access to Studio's DOM, credentials, native commands or robot writes. A widget MAY inspect available log data and robots and make network requests. The SDK SHALL initialize automatically. Studio SHALL surface fatal errors with a reload action and provide a way to start with all extensions disabled.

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

### Requirement: Use configured robots

Widgets, pages and background workers SHALL be able to list the robots from local and Cloud projects with their dimensions, parts and motion, and be told when they change. They SHALL be able to load a robot's or part's model by name. Studio MUST only send files that a robot uses as a model and that are binary glTF. It MUST NOT reveal file paths, folders or the causes of errors, and MUST NOT read projects or models until an extension asks for them.

#### Scenario: Change a robot

- **GIVEN** an extension shows a robot in its own 3D scene
- **WHEN** the user changes the robot's configuration
- **THEN** the extension is sent the new configuration without reloading

#### Scenario: Configuration names another kind of file

- **GIVEN** a part whose model is a text file
- **WHEN** an extension loads the part's model
- **THEN** the load fails without the file's contents or path

### Requirement: Reference resources

Extensions SHALL be able to refer to sources, entries, dashboards, panes and extension pages with plain JSON. A reference to a loaded log SHALL identify it by its contents, not its file name or location. References to live data and unidentified logs SHALL only resolve in the window they came from, until the source closes. Identifying a log MUST NOT delay showing it. Resolving a reference MUST NOT open or change anything, or fall back to another source.

#### Scenario: Rename a log

- **GIVEN** an extension saved a reference to an entry of `qual12.wpilog`
- **WHEN** the user renames the file and opens it again
- **THEN** the reference resolves to the entry in the renamed log

#### Scenario: Different logs with the same name

- **GIVEN** a reference to a log named `robot.wpilog`
- **WHEN** a different log named `robot.wpilog` is open
- **THEN** the reference doesn't resolve

#### Scenario: Another live session

- **GIVEN** a reference to an entry of the live session
- **WHEN** the live connection drops and comes back
- **THEN** the reference still resolves
- **AND** it doesn't resolve once a new session replaces that one

### Requirement: Open resources

An extension SHALL be able to ask Studio to open a reference, optionally at a time from the start of its source. Studio SHALL open a closed log from where the device last read it, then from the team's storage. It SHALL show hidden sources, reveal entries, and focus panes. Studio MUST NOT treat another log at the saved location as the recording. When it can't find the log, Studio SHALL tell the extension and let the user choose the file. Studio MUST NOT navigate during a video export.

#### Scenario: Return to a moment

- **GIVEN** a saved reference to an entry of a closed log, and a time 30 seconds into it
- **WHEN** the extension opens it
- **THEN** Studio opens the log, reveals the entry and moves the cursor to 30 seconds after that log's start

#### Scenario: The file was replaced

- **GIVEN** a different log was saved over the one a reference is to, on the device or in the team's storage
- **WHEN** the extension opens the reference
- **THEN** Studio doesn't keep the different log open, and offers to choose the file

### Requirement: Link to resources

Studio SHALL provide links that open a resource on the same device, and SHALL reject references that only work in one window. It SHALL provide links to share only for logs in the team's storage, synced dashboards and their panes, and pages of the team's extensions. Links SHALL keep the time. The page a link opens SHALL offer to sign in or choose the log's file when that's needed, and explain why when the resource can't be opened.

#### Scenario: Share a local log

- **WHEN** an extension asks for a link to share a log that isn't in the team's storage
- **THEN** it gets no link
- **AND** it can still get one for this device

#### Scenario: Open a teammate's link while signed out

- **WHEN** a signed-out user opens a link to a log in the team's storage
- **THEN** Studio asks them to sign in, then opens the log

### Requirement: Open resource links in the desktop app

In desktop browsers, a link to a log in the team's storage SHALL offer to open in the desktop app, at the same entry and time. A link to a log only this browser has read MUST NOT.

#### Scenario: Storage that browsers can't reach

- **GIVEN** the team's storage only works in the desktop app
- **WHEN** a member opens a link to one of its logs in a desktop browser
- **THEN** Studio says the storage needs the desktop app, and offers to open the link there or download it

### Requirement: Publish to a team

Any member SHALL be able to explicitly publish, update or remove an extension using team storage. Cloud SHALL retain one current revision per ID and apply team encryption, membership, revision checks and cache clearing as for robot projects. Dashboard sharing MUST NOT publish packages. Guests MUST NOT receive team packages.

#### Scenario: Review a log offline

- **WHEN** a member publishes an extension
- **THEN** connected members automatically download the validated package for use on personal and shared dashboards
- **AND** the cached package works offline until removed or the user leaves the team or signs out

### Requirement: Announce automatic updates

Studio SHALL show a brief notification when a team or managed extension that is active on this device automatically changes to another version. The notification MUST NOT take focus or require a response. Updates that arrive while it is showing SHALL share it. Studio MUST NOT announce first installations, failed updates, packages whose version is unchanged, or extensions that are disabled or overridden by another copy.

#### Scenario: One extension updates

- **GIVEN** a member has version 1.3.0 of the team's Swerve Drive extension
- **WHEN** Studio finishes updating it to 1.4.0
- **THEN** a notification says "Swerve Drive updated to v1.4.0"

#### Scenario: Several extensions update together

- **WHEN** three extensions update in quick succession
- **THEN** a single notification says "3 extensions updated"

#### Scenario: Publish from this device

- **WHEN** a member publishes a new version of their local extension
- **THEN** Studio doesn't announce the update on that device, since the local copy stays active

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

### Requirement: Command variations

On web and desktop, an extension command MAY offer one level of choices with unique IDs, names and optional descriptions. Studio SHALL accept a nonempty static list or a separate provider bundle. Opening the command or its shortcut SHALL show a searchable picker. Context menus SHALL show choices inline. Studio MUST preserve the trigger and pass the selected ID separately as `variationId`. Dismissing the choices MUST NOT run the command.

#### Scenario: Find a variation

- **WHEN** a user searches the root palette
- **THEN** static choices appear under their command name and Studio runs no providers

#### Scenario: Open a dynamic submenu

- **WHEN** the user opens a dynamic command's submenu
- **THEN** Studio loads the choices for that context and shows loading, empty or failure states as needed
- **AND** the provider can read the catalog, timeline, samples, storage and dashboard but cannot change Studio data
- **AND** even a single choice requires selection

#### Scenario: Invoke a variation programmatically

- **WHEN** an authorized extension, intent caller or agent requests choices for a command
- **THEN** Studio returns its variations for the supplied arguments and context
- **AND** running the command requires a currently available variation ID

### Requirement: Run commands from extensions

Widgets, pages, background workers and commands SHALL be able to list commands and run them by ID, on web and desktop. An extension MUST find and run only its own commands, commands of other active extensions that declare `public: true`, and Studio's Open, Visualize and Export commands. Studio's other commands MUST stay unavailable, since some control the robot. Arguments and results MUST be JSON, null when omitted.

#### Scenario: Run another extension's command

- **GIVEN** extension A declares a command with `public: true` and extension B runs it with arguments
- **THEN** the command receives the arguments
- **AND** B receives its result
- **AND** agents can't find or run it unless it also declares `mcp: true`

#### Scenario: A command that fails

- **WHEN** a command throws an error or its ID isn't available
- **THEN** the caller's request is rejected with the reason

#### Scenario: A command without public

- **GIVEN** extension A declares a command with `mcp: true` or matching intents, but not `public: true`
- **WHEN** extension B lists commands or runs that command by its ID
- **THEN** the list omits it and the run is rejected

### Requirement: Limit chains of commands

A command MAY run other commands, directly or by intent. Studio MUST track each chain itself and reject a request to run a command that is already waiting in the same chain, before starting it. Separate requests for the same command MUST stay independent. Every command in a chain MUST be limited to the dashboard of the widget that started it. When a command finishes, fails, times out or is canceled, Studio MUST stop the commands it is still running.

#### Scenario: Two commands run each other

- **GIVEN** command A runs command B, and B asks to run A
- **THEN** B's request is rejected without starting A again

#### Scenario: Run a command twice

- **WHEN** a command runs another command twice at the same time
- **THEN** both runs finish with their own results

#### Scenario: The dashboard changes during a chain

- **GIVEN** a widget runs command A, and A runs command B
- **WHEN** the user switches dashboards before B changes the dashboard
- **THEN** B's change is rejected

#### Scenario: Stop a chain

- **GIVEN** command A is waiting for command B
- **WHEN** A times out or its extension is disabled
- **THEN** both commands stop

### Requirement: Match commands to intents

A command SHALL declare in the manifest which intents it handles, and for which kind of resource: an entry, source, dashboard, pane or page. Intents are `open`, `visualize`, `export` or an extension's own, ex. `example.scouting/compare`. An entry declaration MAY narrow the match by source types or decoded kinds, and by a name pattern where `*` stands for any characters. Studio MUST match from the manifest alone, without running extension code.

#### Scenario: Check for a match

- **WHEN** an extension asks whether an intent is available for a resource
- **THEN** Studio answers without running a command or changing anything

### Requirement: Choose a command for an intent

Studio's own command SHALL take an intent before extensions' commands. Otherwise the only matching extension command SHALL take it. When several match, a user's action SHALL open a chooser in the command palette, and an extension's request MUST be rejected with the matching commands so it can pick one. Studio MUST NOT remember choices.

#### Scenario: Several extensions match a request

- **GIVEN** two public commands from different extensions handle `visualize` for raw entries
- **WHEN** a third extension visualizes a raw entry
- **THEN** its request is rejected with both commands' IDs and names
- **WHEN** it repeats the request with one of the IDs
- **THEN** that command runs with the intent and the resource

### Requirement: Studio's intent commands

Studio's own commands SHALL open any resource, visualize entries that a widget can show, and export live data or the original log embedded in an entry. Visualize SHALL add the entry to the dashboard in view the same way as Add to dashboard, in its usual widget or the type the caller picks. Studio MUST NOT create a dashboard or a temporary view for it. With no dashboard open or a locked one, the request MUST be rejected with the reason.

#### Scenario: Visualize in a chosen widget

- **GIVEN** a dashboard is open
- **WHEN** an extension visualizes a number entry and picks a widget type
- **THEN** the entry is added to the dashboard in that type of widget
- **WHEN** it picks a type that can't show the entry
- **THEN** the request is rejected and the dashboard doesn't change

#### Scenario: A resource that isn't open

- **GIVEN** an extension has a reference to an entry in a recording that isn't open
- **THEN** only opening it is available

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

### Requirement: Contribute fields

An extension SHALL be able to declare fields for the field widget in its manifest, without a widget of its own. Each MUST have an ID, a name, and a size in meters, and MAY have a top-down image, a 3D model, an AprilTag family, driver station positions, and whether its halves are mirrored. Packages missing a field's files MUST be rejected, and models MUST embed everything they use. See the widget-field spec for how fields are shown.

#### Scenario: Extension with only a field

- **WHEN** the user installs an extension that only declares a field
- **THEN** the field is listed in the Season option of field widgets
- **WHEN** they disable the extension
- **THEN** widgets showing the field say it isn't available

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
