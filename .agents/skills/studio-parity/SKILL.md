---
name: studio-parity
description: Use when implementing or verifying a Studio workflow across web, desktop, iOS, Android and Systemcore.
---

# Implement and verify a Studio workflow

Start with the user request and the relevant OpenSpec scenario. No platform is the permanent reference.

- Follow the affected task from its entry point through the result, including unchanged implementations. Fix the same root cause wherever it occurs unless the user limits scope.
- Check Systemcore's browser, robot service and background uploads separately when they participate in the workflow.
- Compare the same representative data, permissions and actions on each applicable platform. Check intermediate states and the result. For visual changes, compare populated screenshots side by side. Report what ran on each platform and any gaps. Builds and empty screens alone leave the workflow unverified.
- Preserve native presentation and established exceptions. For new differences in capabilities, navigation, information architecture, defaults, terminology or behavior, document the scope, rationale and a scenario in the owning spec. A missing implementation alone doesn't justify an exception. Flag unresolved product decisions before narrowing a requirement.
- Reuse shared logic where practical. For separate implementations, prefer a shared example under `studio/test-fixtures` with assertions in each platform's tests.
