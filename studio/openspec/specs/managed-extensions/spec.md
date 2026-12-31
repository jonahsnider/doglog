# Managed extensions specification

## Purpose

The Studio operator distributes private extension packages to selected Cloud teams. Members receive updates on supported devices without setting up team storage.

## Requirements

### Requirement: Administer private packages

Only the operator SHALL administer the registry through internal Cloud functions. The CLI SHALL support local operator credentials and deployment credentials for CI. It SHALL default to development, require `--prod` for production, emit JSON results on stdout and report errors on stderr with a nonzero exit code.

#### Scenario: Administer releases and grants

- **WHEN** the operator runs a registry command
- **THEN** Cloud applies the corresponding operation

| Command                    | Effect                                      |
| -------------------------- | ------------------------------------------- |
| `publish <file> [--force]` | Validate and publish a package              |
| `list`                     | List current packages and versions          |
| `info <id>`                | Show the package and enrolled team IDs      |
| `grant <id> <team-id>`     | Enroll a Cloud team                         |
| `revoke <id> <team-id>`    | End a team's access                         |
| `delete <id> --yes`        | Delete the archive, metadata and all grants |

#### Scenario: Publish a package

- **WHEN** the operator publishes a new extension
- **THEN** the CLI checks the standard archive rules and a 50 MiB limit on the compressed file
- **AND** Cloud verifies the file size and SHA-256 and registers the manifest ID with no grants

#### Scenario: Replace a package

- **WHEN** the operator publishes different bytes for an existing ID
- **THEN** the version must increase under semantic versioning unless the operator supplies `--force`
- **AND** successful replacement preserves grants and deletes the previous archive
- **AND** rejected replacements leave the current release intact

#### Scenario: Repeat a command

- **WHEN** the operator republishes identical bytes or repeats a grant or revocation
- **THEN** the command succeeds without changing the registry

### Requirement: Authorize discovery and downloads

Cloud SHALL grant access per extension and immutable Cloud team ID. Only current members of enrolled teams SHALL discover the package or download it. Every download SHALL authenticate the caller, check current membership, grant and revision, and return bytes without disclosing a storage URL.

#### Scenario: Share a download link

- **WHEN** a guest, another team or a former member requests the same download
- **THEN** Cloud withholds the package and reveals no private extension details

#### Scenario: Join an enrolled team

- **WHEN** a member signs in on web or desktop Studio
- **THEN** Studio automatically installs and enables assigned packages regardless of team storage and encryption settings
- **AND** users without assignments see no registry interface

### Requirement: Synchronize managed installations

Studio SHALL subscribe to assignments, verify hashes, validate archives and check compatibility before replacing a package. Successful changes SHALL take effect for subsequent uses without interrupting log playback or an active parse. Studio SHALL announce updates as described in the extensions spec. Studio SHALL preserve dashboard configuration and extension state.

#### Scenario: Update fails

- **WHEN** a release is invalid, incompatible or fails to download
- **THEN** Studio keeps the previous usable installation and shows the issue in Settings
- **AND** retries transient failures with exponential backoff
- **AND** waits for a changed release or compatible Studio version before retrying a known invalid or incompatible package

#### Scenario: Work offline

- **WHEN** the device loses connectivity
- **THEN** cached packages remain usable indefinitely for the same membership
- **AND** sign-out, membership change or observed withdrawal clears the affected packages and disable preferences
- **AND** a later grant starts enabled

### Requirement: Manage local preferences

Settings SHALL identify these installations as Managed and show their details. Users MAY enable or disable each on this device. Studio MUST NOT offer export, removal or team publication of managed packages.

#### Scenario: Disable a managed package

- **WHEN** a member disables the managed copy
- **THEN** Studio keeps it updated and respects the preference across releases
- **AND** the next eligible source can run instead
