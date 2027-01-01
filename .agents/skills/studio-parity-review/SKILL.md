---
name: studio-parity-review
description: Review a DogLog Studio workflow across platforms during an independent self-review or a requested parity audit. Use for changes to behavior, capabilities, defaults, terminology or their specs.
---

# Review a Studio workflow

For an independent change review, follow the affected journey below. For a requested audit, first [inventory the scope](audit.md), then apply the same checks to each capability. Keep a routine review bounded to the change.

Start from the user's request and the relevant requirements in `studio/openspec/specs`. Describe one concrete user journey from entry point to observable result. Include the adjacent step that makes the change useful. Choose data that would expose a difference, including a relevant boundary such as nested content, a restricted role or a second source.

Trace that journey independently in `studio/src`, `studio/ios/Sources` and `studio/android/src/main/java/studio/doglog`, including unchanged callers. Check desktop branches for native capabilities. Follow shared code through `studio/src/embed` to the native controls that actually invoke it. A shared renderer alone doesn't prove a control is reachable.

Trace applicable Systemcore workflows through the browser, robot service and background uploads in `studio/systemcore`. Check Cloud consumers of shared rules too.

Walk the same concrete input through each implementation. For collections, use multiple levels and siblings. Write down the exact visible items before the first action, after it and on return. Compare how many steps it takes to reach the target. Check the structure of intermediate screens even when the final values agree.

Compare what users can discover, do and recover, including defaults, names and persisted results. Accept native controls and layouts that preserve the task. Trust established, justified differences unless the change undermines their rationale. For a missing capability or a newly narrowed spec, look for a product decision or concrete constraint. If neither exists, flag the open decision. No platform wins by default.

Check whether tests or observed interactions exercise the same populated scenario on each applicable platform. Distinguish code inspection from execution. If evidence is missing, name the smallest check that would resolve the uncertainty. Don't infer a defect from missing evidence alone.

Use the parent review's reporting format. Give the repro, differing outcomes and source locations for each material issue. Distinguish regressions from pre-existing gaps in the touched journey. Report the latter separately even if outside the diff. Skip unrelated discrepancies and cosmetic differences. Treat missing interaction cues as functional when they affect discovery. Don't edit files or launch another reviewer.
