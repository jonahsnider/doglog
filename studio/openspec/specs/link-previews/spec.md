# link-previews Specification

## Purpose

Define what chat apps and social sites show when someone shares a Studio link. Cloud dashboard previews do not reveal dashboard contents.

## Requirements

### Requirement: Generic preview

Every Studio page SHALL have a link preview with the title "DogLog Studio", a short description of Studio, and an image of Studio's logo and name, large and centered on Studio's dark background. Dashboard links that are invalid or unsupported MUST show this preview too.

Only the home page MAY offer the silent logo video, and only to preview clients known to autoplay and loop it. Caches MUST keep the video and image-only variants separate.

#### Scenario: Share the home page

- **WHEN** someone shares a link to Studio's home page in a chat app
- **THEN** the preview shows "DogLog Studio", its description, and the generic image

#### Scenario: Share an invalid dashboard link

- **WHEN** someone shares an invalid or unsupported dashboard link
- **THEN** the preview is the generic one

### Requirement: Cloud dashboard link preview

A Cloud dashboard link SHALL show the owning team's name centered in the preview, with the Studio logo and wordmark in the lower-left corner inside the image's safe padding. The preview MUST NOT expose the team number, the person who copied the link, other account information, the dashboard name, entry names, layout, widget settings, or bindings.

#### Scenario: Paste a Cloud dashboard link into a chat

- **GIVEN** a team with a configured team number shares a Cloud dashboard named "Auto tuning" with a graph bound to `/Robot/Drive/Speed`
- **WHEN** a chat app fetches the preview without signing in
- **THEN** the image shows the team name and Studio branding, without the team number, dashboard name, entry name, pane layout, or sharer

### Requirement: Team invite preview

A valid Cloud invite SHALL show the team name centered, "Team invite" in the upper-left corner, and Studio branding in the lower-left corner. The image MUST NOT include the invite token, team secret, or inviter's identity. Fetching the image MUST NOT accept the invite.

#### Scenario: Share a team invite

- **WHEN** a chat app fetches a valid invite without signing in
- **THEN** it receives the team's invite image without needing the team secret

#### Scenario: Revoke a team invite

- **WHEN** a chat app requests the image after an admin revokes the invite
- **THEN** it receives the generic Studio image

### Requirement: Log link preview

A link to a run or file in a team's storage SHALL show what it points to centered in the preview, with "Shared run", "Shared file", or "Shared folder" in the upper-left corner and the Studio logo and wordmark in the lower-left corner like Cloud dashboard links. A run MUST show as its match or start time, and a file as its name under its run. Previews SHALL be made from the link alone, without reaching storage or Cloud, so they MUST NOT show the team or anything not in the link.

#### Scenario: Paste a link to a match

- **WHEN** a chat app fetches the preview of `https://doglog.studio/logs/2027/CAPH/Q18/stands.mp4`
- **THEN** the image shows "CAPH Q18" with `stands.mp4` under it, labeled "Shared file"

### Requirement: Preview appearance

Preview images SHALL be 1200 by 630 pixels, in dark mode with the default theme color, since they can't know the viewer's theme. Link previewers MUST be told to show them as large images.

#### Scenario: Custom theme

- **GIVEN** the user who copies a dashboard link uses a light theme with another theme color
- **WHEN** someone shares the link
- **THEN** the preview image still uses dark mode and the default theme color

### Requirement: Privacy

Link previews SHALL be made from public metadata without decrypting dashboard data. Dashboard, invite, and log links MUST NOT be stored or logged by the servers that make their previews. Opening a Cloud dashboard link MUST NOT publish a dashboard to Cloud or a robot.

#### Scenario: Preview a link

- **WHEN** a chat app fetches a dashboard link's preview
- **THEN** the preview is made without decrypting the dashboard or logging the link

### Requirement: Fresh previews

Preview images SHALL be cached by link previewers for at most a day, so changes to how previews look reach links that were already shared.

#### Scenario: Preview design changes

- **GIVEN** a dashboard link was shared yesterday
- **WHEN** a new version of Studio changes how preview images look
- **THEN** previewers that fetch the image again after a day get the new look
