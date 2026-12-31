# Log parsers Specification

## Purpose

Teams can open their own recorded telemetry in Studio. A parser reads one file and supplies entries for ordinary playback, dashboards, expressions and analysis. Studio handles file access, scheduling and display.

## Requirements

### Requirement: Contribute parsers

Web and desktop Studio SHALL accept any combination of widgets, data processors and log parsers with at least one contribution. Each `logParsers` item MUST declare an extension-scoped unique `id`, a display `name`, one or more dotted filename suffixes in `extensions` and a relative JavaScript `entrypoint`. The bundle MUST be self-contained, including any WebAssembly bytes. Existing extension distribution and development rules SHALL apply.

#### Scenario: Install a parser without a widget

- **GIVEN** a package with `"logParsers": [{"id":"drive","name":"Drive telemetry","extensions":[".csv"],"entrypoint":"drive.js"}]` and no widgets
- **WHEN** the user installs it and goes offline
- **THEN** Studio can open matching files without fetching dependencies
- **AND** a replacement missing drive.js fails without replacing the installed parser

### Requirement: Resolve a recording

Studio SHALL resolve parsers for the picker, drop, recents, URLs, desktop arguments, deep links, storage and embedded recordings. Built-in probes SHALL retain their existing content recognition regardless of filename. Studio MUST only run extension detectors for declared suffixes, matched case-insensitively. Optional boolean detectors read a File or bounded prefix. Omission accepts the suffix. Studio SHALL limit detection time, isolate failures and report diagnostics.

#### Scenario: Several CSV dialects

- **GIVEN** Studio has waited for extensions to initialize on cold start
- **WHEN** one detector accepts a file, another rejects it and a third times out
- **THEN** Studio opens it automatically with the accepting instance and disposes of the others
- **AND** the next file gets fresh instances

#### Scenario: Several matches

- **WHEN** more than one parser accepts a file, including a built-in
- **THEN** Studio asks which to use, identifying built-ins and extension authorship on each open
- **AND** if parsing fails, Studio shows the error and offers the other matches without silently switching

#### Scenario: No matches

- **WHEN** no parser accepts a file
- **THEN** Studio reports the unsupported format or detection failure and identifies a previously used extension when known
- **AND** a .hoot file without a matching parser retains conversion guidance

### Requirement: Isolate third-party execution

Each candidate, including team code, MUST run in its own terminable sandbox off the main thread. Only the recording, bundle and parser API SHALL be available. It MUST deny network requests, credential access, persistent storage, other files, Studio state and native commands. Studio MUST validate output in trusted code and bound message sizes and outstanding batches. Platforms without verified isolation, native phone clients and public embeds MUST disable third-party parsers.

#### Scenario: Cancel a stuck parser

- **WHEN** the user cancels while a parser loops synchronously
- **THEN** Studio terminates it and stops the download without waiting for cooperation

#### Scenario: Replace or remove a parser

- **WHEN** an installed parser updates during a read
- **THEN** the current read finishes on its original version
- **AND** disabling or removing the extension terminates active execution and preserves decoded data
- **AND** completed logs remain usable without the extension

#### Scenario: Develop a parser

- **WHEN** a connected development bundle changes
- **THEN** Studio reparses affected open recordings and preserves the dashboard, playback position where possible and unrelated sources
- **AND** diagnostics identify the selected parser, detection and parsing times, console output and errors with stack traces

### Requirement: Emit typed samples

Studio SHALL accept typed samples and batches directly, including primitive scalars and arrays, JSON, custom structures and recognized geometry types. Authors MAY supply schemas, units and other metadata subject to native validation, recording details, progress and partial-read warnings. Parsers MUST preserve source time. Individual samples use seconds and bulk timestamps may specify seconds, milliseconds, microseconds or nanoseconds.

#### Scenario: Parse a single recording

- **GIVEN** the unified SDK exposes separate widget and framework-independent parser entry points
- **WHEN** an author supplies a parser
- **THEN** it reads one file without interactive configuration, live connections, format writing or access to sibling files

#### Scenario: Repeated and unordered samples

- **WHEN** a parser declares the same normalized path and type twice and appends out of order
- **THEN** both handles write to the same entry and Studio sorts stably, preserving repeated values and timestamp ties
- **AND** conflicting declarations, invalid times, mismatched lengths or invalid values produce errors naming the parser and entry

#### Scenario: Interrupted recording

- **WHEN** a sequential parser finishes with a truncation warning
- **THEN** Studio publishes the valid data and identifies the incomplete read

### Requirement: Schedule indexed reads

Parsers MAY register columns with shared typed clocks, optional record end offsets and synchronous or asynchronous deferred reads. Studio SHALL support dictionary-encoded strings, preserve clock sharing and normalize each shared clock once. Submitted buffers MUST remain immutable and Studio MUST only transfer ownership when no pending read needs them. Studio SHALL publish dashboard entries first, finish background decoding and release the parser.

#### Scenario: Background decode failure

- **WHEN** a column fails after the dashboard appears
- **THEN** Studio preserves decoded entries and reports the affected entry and incomplete read

### Requirement: Stream eligible downloads

Studio SHALL own downloads and keep URLs and credentials outside the sandbox. For streaming URL and object storage reads, Studio SHALL start an opted-in sequential parser as soon as selection permits, replaying the detection prefix exactly once and respecting backpressure. A prefix detector MUST receive explicit prefix data. Complete-file detectors and random-access parsers SHALL receive a complete File. Buffered providers MAY deliver complete files only.

#### Scenario: A detector needs the footer

- **WHEN** a stream-capable parser and a full-file detector both claim a download
- **THEN** Studio waits for detection and any choice before parsing and reuses the downloaded bytes

### Requirement: Open embedded recordings

Studio SHALL match log:<format> records using the corresponding dotted suffix and ordinary detection. Studio SHALL consolidate ambiguous choices where possible, namespace entries and align clocks using available timestamps and record offsets. Extensions MUST NOT initiate nested parsing.

#### Scenario: Missing or broken embedded parser

- **WHEN** one embedded recording cannot be read
- **THEN** the parent and other recordings remain usable and Studio preserves the original bytes for export

### Requirement: Preserve built-in performance

Studio SHALL register trusted built-ins statically in the log worker, independently of extension availability. Built-ins MUST stay out of extension management. REVLOG SHALL use the public indexed parser contract. WPILOG SHALL retain specialized indexing, streaming, decompression, recovery and recording restoration. Reader capabilities SHALL control reprioritization and safe early transfers. Packages MUST NOT grant themselves trusted execution.

#### Scenario: Compare readers before migration

- **WHEN** a built-in reader changes
- **THEN** representative benchmarks compare first dashboard data, completion, peak memory and copying against the prior implementation
- **AND** migration requires equivalent output without repeatable performance regression, including generated REVLOG coverage
