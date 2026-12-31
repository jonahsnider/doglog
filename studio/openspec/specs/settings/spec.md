# settings Specification

## Purpose

Define the Settings page, where users configure Studio and see which version is running. Settings persist locally on the device unless specified otherwise.

## Requirements

### Requirement: Settings sections

Settings SHALL show the available sections in this order: Robot, Simulator, Robot projects, Extensions, Appearance, Preferred units, Accessibility, Sharing (when signed out of Cloud), and System. Each section SHALL have its description beside its settings on wide windows and above them on narrow ones. On wide windows, the section's title and description SHALL stay in view while its settings scroll past.

#### Scenario: Find the theme

- **WHEN** the user opens Settings
- **THEN** the theme and theme color settings are under Appearance
- **AND** the high contrast, visualization colors, and reduce motion settings are under Accessibility

#### Scenario: Scroll through a long section

- **GIVEN** a wide window
- **WHEN** the user scrolls partway through the Simulator section
- **THEN** its title and description stay at the top of the page beside its settings
- **AND** they scroll away with the end of the section

### Requirement: Settings navigation

Nested Settings pages SHALL link back to Settings in the header and keep Settings selected in the sidebar. The Robot editor SHALL remain a standalone page regardless of where the user opens it.

#### Scenario: Manage extensions

- **WHEN** the user chooses Manage extensions in Settings
- **THEN** the header shows Settings / Extensions and the sidebar keeps Settings selected
- **AND** selecting Settings in the header returns to the main Settings page

### Requirement: Release channel setting

On desktop, Settings SHALL show all three release channels under System, with descriptions for Nightly and Dev. Studio MUST remember the choice on this device and default to the installed build's channel until the user makes a choice. The web app MUST NOT offer the setting.

#### Scenario: Choose a different release channel

- **GIVEN** Studio was installed from Stable and is offering a Stable update
- **WHEN** the user selects Dev
- **THEN** Studio stops offering the Stable update and checks Dev instead
- **AND** Studio does not install anything until the user chooses to update
- **AND** Dev remains selected after Studio restarts

### Requirement: Theme setting

Settings SHALL let users choose a light, dark, or system color theme, and each option MUST show a preview of Studio in that theme.

#### Scenario: Follow system

- **GIVEN** the theme is set to system
- **WHEN** the operating system switches to dark mode
- **THEN** Studio switches to the dark theme

### Requirement: Name setting

Settings SHALL let users who are signed out of Cloud set the name others see in shared dashboards. While it's blank, it MUST show the anonymous name others see instead. While a Cloud account is linked, Settings MUST hide the Sharing section without changing the saved local name.

#### Scenario: Set a name

- **WHEN** the user sets their name to Jonah
- **THEN** others in shared dashboards see them as Jonah

#### Scenario: Sign out of Cloud

- **GIVEN** the user set a local name before linking a Cloud account
- **WHEN** they sign out of Cloud
- **THEN** the Sharing section returns with the saved local name

### Requirement: Robot connection setting

Settings SHALL let users set the robot connection target as a team number or an IP address. While it's blank and the user's Cloud team has a default team number, Connect MUST use the team's number, and the setting MUST show it and say that clearing an entered target returns to it. The team's number MUST NOT be saved as the setting.

#### Scenario: Team number

- **WHEN** the user enters team number 581
- **THEN** Connect targets the standard robot address for team 581

#### Scenario: IP address

- **WHEN** the user enters `10.5.81.2`
- **THEN** Connect targets `10.5.81.2`

#### Scenario: Team default

- **GIVEN** the user's Cloud team's default team number is 581
- **WHEN** the user clears the robot connection setting
- **THEN** Connect targets the standard robot address for team 581
- **WHEN** the team's default changes to 254
- **THEN** Connect targets the standard robot address for team 254

### Requirement: Valid robot connections

Team numbers MUST be from 1 to 25599, the range robot addresses can hold. Studio SHALL ignore spaces around the robot connection. While it's invalid, Studio MUST say what to enter and MUST NOT connect to it.

#### Scenario: Team number out of range

- **WHEN** the user enters 25600
- **THEN** the setting asks for a team number or an IP address, and Connect doesn't target it

### Requirement: Live bandwidth setting

The Robot section SHALL offer a "Reduce live bandwidth" switch, off by default. It MUST explain that Studio samples background entries about every 2 seconds and that live recordings can miss changes. Changing the switch SHALL apply to the current live session without clearing its history.

#### Scenario: Enable while recording

- **GIVEN** Studio is recording a live session
- **WHEN** the user enables Reduce live bandwidth
- **THEN** the recording continues with the same history and new incoming updates

### Requirement: Simulator settings

On web and desktop, the Simulator section SHALL remember a remote NetworkTables base URL and an optional controls URL on this device. Studio SHALL accept HTTP(S) and WS(S) links with optional ports and proxy paths, use the corresponding WebSocket protocol and reject credentials, query strings and fragments. Leaving NetworkTables blank selects the local simulator. Starting a local project on desktop MUST always connect locally.

#### Scenario: Change remote simulators

- **GIVEN** a live simulator session
- **WHEN** the user changes the NetworkTables address and presses Enter or leaves the field
- **THEN** Studio clears the previous simulator's controls URL and checks the new address
- **AND** Studio switches when reachable, keeping the current session if the check fails

#### Scenario: Change the controls port

- **GIVEN** Studio is receiving remote simulator data
- **WHEN** the user changes the controls URL to `wss://sim.example.com:8444` and leaves the field
- **THEN** Studio connects controls on port 8444 without restarting NetworkTables
- **AND** clearing the field releases controls while telemetry continues

### Requirement: Simulator controls settings

The Simulator section SHALL hold the simulator's controllers, their key bindings, and the practice match timings, as the simulator-controls spec's [controllers in Settings](../simulator-controls/spec.md#requirement-controllers-in-settings), [key bindings in Settings](../simulator-controls/spec.md#requirement-key-bindings-in-settings), and [practice timings](../simulator-controls/spec.md#requirement-practice-timings) say. The simulator controls card's … menu MUST open this section.

#### Scenario: Open from the card

- **GIVEN** the live session is connected to the simulator
- **WHEN** the user chooses Simulator settings from the card's … menu
- **THEN** Settings opens scrolled to the Simulator section

### Requirement: Robot projects setting

On web and desktop, Settings SHALL list local robot projects, one row per folder with its name and the names of its robots. Each row MUST offer buttons to edit its robots in the [Robot editor](../robot-editor/spec.md), except in the phone layout, and to remove the project, and the list MUST offer a button to add a project, the same as the robot widget's "Add project…" and "Remove project". Where projects can't be added, the add button MUST be disabled and say why.

#### Scenario: Add a project from Settings

- **WHEN** the user presses Add project in Settings and chooses a robot project
- **THEN** the project is listed with its robots
- **AND** its robots are in every robot widget's Robot option

#### Scenario: Remove a project from Settings

- **GIVEN** a robot widget showing the robot "581 2026"
- **WHEN** the user removes its project in Settings
- **THEN** the swerve drivebase is drawn, with a note that "581 2026" isn't added on this device

### Requirement: Cloud robot projects setting

The robot projects list SHALL also list the team's Cloud robot projects, as the cloud-robot-projects spec's [Cloud projects in Settings](../cloud-robot-projects/spec.md#requirement-cloud-projects-in-settings) says.

#### Scenario: Member of a team with a Cloud project

- **GIVEN** a member of a team that shared "581 2026"
- **WHEN** they open Settings
- **THEN** the robot projects list has the Cloud project with a cloud icon

### Requirement: Drop robot projects on Settings

On web and desktop, the Settings page SHALL be a drop target for project folders: while a folder is dragged over it, the robot projects list MUST be highlighted with a label saying dropping adds a robot project, scrolled into view, in place of the window's drop overlay. A folder dropped anywhere on the page MUST be added as "Add project" does, saying why when it can't be, even when it has logs or isn't recognized as a robot project. Logs dropped on it MUST still open.

#### Scenario: Drop a folder on Settings

- **WHEN** the user drags a folder over the Settings page
- **THEN** the robot projects list is highlighted and says dropping adds a robot project
- **WHEN** the user drops it
- **THEN** it's added as a robot project, or a message says why it can't be

### Requirement: Media controls setting

Settings SHALL let users turn media controls for log playback on or off, defaulting to off.

#### Scenario: Default

- **WHEN** Studio is opened for the first time
- **THEN** media controls are off

### Requirement: Natural scrolling setting

Where the browser doesn't report whether the system uses natural scrolling, Settings SHALL let users say whether it does, defaulting to on, so scrolling the timeline follows their fingers. Where the browser reports it, like Safari and the desktop app on macOS, the setting MUST be hidden and the reported direction used.

#### Scenario: Natural scrolling off

- **GIVEN** the browser doesn't report the scroll direction
- **AND** the user turned natural scrolling off
- **WHEN** the user swipes right over the timeline bar
- **THEN** the cursor moves right

### Requirement: Persisted settings

Settings and UI state MUST be saved on the device and restored when Studio reopens, except in embeds, which save nothing (see the embedding spec). Settings MUST be shared by every open Studio tab or window, so a change in one appears in the others immediately. Each tab or window MUST keep its own data source, timeline, and layout UI state, like whether the sidebar is collapsed, with the most recent change used when a new window opens or Studio reopens.

#### Scenario: Restore settings

- **GIVEN** the user set the theme to light
- **WHEN** Studio is reopened
- **THEN** the light theme is used

#### Scenario: Change settings in another tab

- **GIVEN** Studio is open in two tabs
- **WHEN** the user sets the theme to light in one tab
- **THEN** the other tab switches to the light theme

#### Scenario: Collapse the sidebar in another tab

- **GIVEN** Studio is open in two tabs
- **WHEN** the user collapses the sidebar in one tab
- **THEN** the other tab's sidebar stays expanded
- **AND** a newly opened tab starts with the sidebar collapsed

### Requirement: Theme color setting

Settings SHALL let users choose a theme color preset of DogLog, match13, FrogLog, HogLog, Neutral, their team, or Custom, defaulting to DogLog. The presets MUST be shown as cards in a grid, two rows at the settings page's full width, each with circular previews of its light and dark colors. Custom MUST let users pick any color, defaulting to `#1c1816`, and reset it to the default, and MUST keep the picked color while another preset is selected.

#### Scenario: Custom color

- **GIVEN** Custom is selected
- **WHEN** the user picks a blue color
- **THEN** Studio's light and dark themes are regenerated from that blue

#### Scenario: Keep custom color

- **GIVEN** the user picked a blue custom color
- **WHEN** the user selects Neutral and then Custom again
- **THEN** the custom color is still blue

#### Scenario: Reset

- **GIVEN** the user picked a custom color
- **WHEN** the user resets it
- **THEN** the custom color is `#1c1816` again

### Requirement: Team colors

The team preset SHALL use the team's primary and secondary colors from frc-colors.com, for the Cloud team's team number or, without one, the robot connection's team number. Its card MUST show the team's custom preset name if it has one, otherwise the team number, ex. "Team 254", or "Your team" without a number. Studio MUST cache the colors so they work offline and refresh them on launch and when the team number changes.

#### Scenario: Team with a custom preset name

- **GIVEN** the robot connection is `581` and the user isn't on a Cloud team
- **WHEN** the user selects the "go dogs" preset
- **THEN** Studio's themes are generated from team 581's colors on frc-colors.com
- **AND** Settings says the colors are team 581's

#### Scenario: Team without colors

- **GIVEN** the robot connection is a team number without colors on frc-colors.com
- **WHEN** the user selects the team preset
- **THEN** Studio uses DogLog's colors
- **AND** Settings says the team has no colors on frc-colors.com

#### Scenario: No team number

- **GIVEN** the robot connection is an IP address and the user isn't on a Cloud team
- **WHEN** the user selects the Your team preset
- **THEN** Studio uses DogLog's colors
- **AND** Settings asks for a team number in Robot connection

### Requirement: Default theme color

Settings SHALL remember whether the user has picked a preset, and use DogLog until they do. When the device gets a Cloud team number, by joining a team or by the team setting one, Studio SHALL keep DogLog for Team 581 and switch to the team preset for other teams if the user hasn't picked a preset. A picked preset MUST stay selected, including DogLog.

#### Scenario: Join a Cloud team

- **GIVEN** the user hasn't picked a theme color preset
- **WHEN** the user joins a Cloud team whose team number is 254
- **THEN** the Team 254 preset is selected with team 254's colors

#### Scenario: Join Team 581

- **GIVEN** the user hasn't picked a theme color preset
- **WHEN** the user joins Cloud team 581
- **THEN** Studio keeps the DogLog preset

#### Scenario: Join a Cloud team with a chosen preset

- **GIVEN** the user picked FrogLog or DogLog
- **WHEN** the user joins a Cloud team with a team number
- **THEN** the picked preset stays selected

### Requirement: High contrast setting

Settings SHALL offer a "High contrast" switch, off by default. It MUST explain that high contrast is always on when the system asks for more contrast.

#### Scenario: High contrast

- **GIVEN** the DogLog preset is selected
- **WHEN** the user turns on High contrast
- **THEN** Studio's light and dark themes use high contrast colors

### Requirement: Visualization colors setting

Settings SHALL let users choose Default, Red–green (protan), Red–green (deutan), or Blue–yellow (tritan) for widget series colors, defaulting to Default. The selected value and each option SHALL show the palette's nine series colors for the current appearance, in series order.

#### Scenario: Change visualization colors

- **GIVEN** a graph has a series assigned to color slot 2
- **WHEN** the user selects Blue–yellow (tritan)
- **THEN** the series and its legend use slot 2 from the tritan palette
- **AND** the app theme, contrast, and saved dashboard are unchanged

### Requirement: Reduce motion setting

Settings SHALL let users turn reduce motion on or off, defaulting to off. While it's on, Studio MUST reduce motion everywhere it would when the system is set to reduce motion. While it's off, Studio MUST still follow the system.

#### Scenario: Reduce motion without the system setting

- **GIVEN** the system isn't set to reduce motion
- **WHEN** the user turns reduce motion on and splits a pane
- **THEN** the new pane appears at its full size without animating

#### Scenario: System reduces motion

- **GIVEN** the system is set to reduce motion
- **AND** reduce motion is off in Settings
- **WHEN** the user splits a pane
- **THEN** the new pane appears at its full size without animating

### Requirement: Reduce transparency setting

Settings SHALL let users turn reduce transparency on or off, defaulting to off, wherever Studio shows a native window backdrop. While it's on, the window frame MUST be solid as it is when the system requests reduced transparency. While it's off, Studio MUST still follow the system.

#### Scenario: Reduce transparency without the system setting

- **GIVEN** Studio shows a native window backdrop and the system isn't set to reduce transparency
- **WHEN** the user turns reduce transparency on
- **THEN** the window frame becomes solid in the current theme

#### Scenario: No native backdrop

- **WHEN** Studio runs without a native window backdrop, ex. in a browser
- **THEN** Settings doesn't show reduce transparency

### Requirement: Version info

Settings SHALL show the running Studio version and, when Studio was built from a Git repository, the short hash of the commit it was built from. The version info SHALL sit at the bottom of the page, below the settings, even when the settings are shorter than the window. The footer text SHALL be selectable so users can copy it.

#### Scenario: Built from Git

- **GIVEN** Studio version 2026.1.0 was built from commit `9867e24`
- **WHEN** the user opens Settings
- **THEN** Settings shows version 2026.1.0 and commit `9867e24`
- **AND** the user can select and copy the version and commit hash together

### Requirement: Project links

Settings SHALL link to the DogLog GitHub repository and to the author's website next to the version info.

#### Scenario: Open a link on desktop

- **GIVEN** the user is using the desktop app
- **WHEN** the user clicks the GitHub link in Settings
- **THEN** the repository opens in the system's default browser

### Requirement: Preferred units

Studio SHALL let users choose distance, linear velocity, angle, angular velocity and temperature units independently for graphs, histograms and tables. Users MAY choose the logged unit for each. Automatic defaults SHALL use the device locale's region, with feet, feet per second and Fahrenheit in the US and meters, meters per second and Celsius elsewhere. Angles SHALL default to degrees and angular velocities to RPM in every region.

#### Scenario: Automatic distance

- **GIVEN** a user with a US locale and no distance preference
- **WHEN** they plot an elevator height logged in inches
- **THEN** the graph shows feet

### Requirement: Account unit preferences

Signed-in choices SHALL sync with the Cloud account, including accounts without a team. Studio MUST cache them for offline viewing and keep signed-out choices separate on the device. Automatic settings MUST resolve on each device.

#### Scenario: Same account in two regions

- **GIVEN** a user chooses degrees and leaves temperature on Automatic on a device with a US locale
- **WHEN** they sign in on a device with a Canadian locale
- **THEN** angles use degrees and temperature uses Celsius
- **AND** their original device still uses Fahrenheit
