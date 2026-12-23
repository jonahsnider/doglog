# Extensions Specification

## Purpose

Teams build visualizations for their robots and share them as dashboard widgets. Studio manages the data, settings and dashboard. Authors choose their build tools and supply the rendered page.

## Requirements

### Requirement: Install and manage extensions

Web and desktop Studio SHALL accept a `.doglogx` ZIP with a root `manifest.json` and widgets, log parsers or both. Extensions MUST declare a stable ID, name, semantic version and exact Studio target. Widget IDs MUST be unique within their extension. Studio SHALL validate paths, limit extraction, check referenced pages, parser bundles and icons, and reject invalid packages before replacing an installation. Installation SHALL disclose access to logs and network requests.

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

Studio SHALL list each active widget type in the picker and offer compatible widgets when adding entries. A widget MAY declare ordered single or multiple bindings, default paths, an icon, a description and typed options. Studio SHALL provide its usual pane controls, options, duplication and persistence, including per-instance JSON state. New options use defaults. Unrecognized configuration SHALL survive updates. The native phone app and public embeds MUST NOT run extensions.

#### Scenario: Missing extension

- **WHEN** a dashboard refers to an unavailable widget type
- **THEN** Studio shows a placeholder and preserves its bindings and settings
- **AND** installing the matching extension restores the widget without editing the dashboard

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

Studio SHALL let agents inspect extensions, register and disconnect development servers, install local packages where file access is available, publish, remove and inspect bounded diagnostics. Existing dashboard commands SHALL accept active custom widget types.

#### Scenario: Debug a widget

- **WHEN** a widget reports an error
- **THEN** an agent can identify the extension and pane and read the reported error
