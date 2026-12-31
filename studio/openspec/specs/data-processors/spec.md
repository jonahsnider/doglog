# Data processors Specification

## Purpose

Extensions derive entries, field overlays and timeline annotations from a recorded or live source. Authors can use the same stateful algorithm for both.

## Requirements

### Requirement: Resolve processor inputs

Web and desktop Studio SHALL accept standalone processors with a unique ID, name, relative JavaScript entrypoint, input names and at least one output entry, overlay or annotation group. Studio MUST expose the declared outputs of active processors in each visible source that supplies all inputs. Inputs MAY include outputs of other processors. Studio MUST exclude unresolved dependencies, cycles and processors whose outputs would replace existing entries.

#### Scenario: Chain processors

- **GIVEN** a shot counter consumes events that another processor derives from velocity
- **WHEN** a source supplies velocity
- **THEN** both outputs appear in the entry browser regardless of registration order
- **AND** reading the counter starts both processors

#### Scenario: A real entry arrives later

- **WHEN** a live source announces a processed entry's name
- **THEN** the logged entry takes precedence and downstream processors use it

### Requirement: Process samples on demand

Studio SHALL initialize a fresh worker per processor and source when a consumer reads an output, a field widget requests an overlay or a declared annotation group is visible. It MUST feed samples in chronological order, await each result and assign returned values the input timestamp. Times in the processor API SHALL use seconds from the source start. Studio MUST validate output names, types, shapes and annotations and report processor failures through extension diagnostics.

#### Scenario: Replay and late data

- **WHEN** a user seeks backwards
- **THEN** Studio reads the existing output history without incrementing processor state again
- **WHEN** input history is reordered, shifted or trimmed
- **THEN** Studio discards stale results and recalculates from retained inputs

#### Scenario: Remove an extension

- **WHEN** a processor becomes unavailable or its source closes
- **THEN** Studio stops the worker and removes its outputs, overlays and annotations
- **AND** dashboard bindings and original recordings remain unchanged

### Requirement: Isolate processor execution

Processors MUST run outside the UI in a terminable worker without persistent storage or native commands. They MAY make network requests under the browser's network rules without additional permissions. Studio MUST keep log parser network isolation intact. Native phones and public embeds MUST NOT execute processors because they do not host third-party extensions.

#### Scenario: Network access

- **WHEN** a processor requests a network resource that accepts its origin
- **THEN** it can use the response in its output
- **AND** a log parser in the same extension still cannot access the network
