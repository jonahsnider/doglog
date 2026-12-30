# Maintaining the Studio design guide

Keep [the guide](DESIGN.md) short enough to read in full before UI work. Add a rule only if it helps someone make a design decision across multiple features and they couldn't infer it from nearby code.

## What belongs where

- Check Astryx and the `team581-design` skill first. Propose conventions shared by all Team 581 apps in `@team581/astryx-theme`.
- Keep feature behavior and platform-specific scenarios in [OpenSpec](openspec/specs).
- Explain implementation details and one-off exceptions next to the code.

## How to phrase a rule

State the general decision. Name a shared component when choosing the right one would otherwise be difficult. Prefer revising an existing rule to adding a new one.

For example, "Reserve widget content for the widget's own gestures" helps anyone adding navigation. The exact placement of a phone's pane switcher belongs in the dashboard spec.

Read the proposed guide in full. Remove repetition, then show the user the diff and wait for approval before editing.
