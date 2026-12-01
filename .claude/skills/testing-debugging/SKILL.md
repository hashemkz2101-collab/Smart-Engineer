---
name: testing-debugging
description: "Testing and debugging: unit, integration, API, UI, Playwright end-to-end, migrations, security and regression tests, test reports. Use to verify changes or fix bugs."
---

# Testing and debugging

## Debugging

1. Reproduce; capture the exact command, input and error.
2. Find the cause with evidence before editing.
3. Write a failing test, fix, see it pass, run the neighbouring tests.
4. Report cause, fix and what could still be affected.

## Verification

- Every important change has a test proportional to its risk.
- Report only what ran. Skipped, not installed and not run are different from passed.
- Do not weaken or delete a test to get a pass without saying why and asking.
- Never point tests that clear data at a real database.

## Run

From the repository root: `python <this skill>/scripts/run_checks.py --repo .` runs the checks
available on this machine and prints PASS, FAIL or SKIPPED with reasons. `--list` shows the plan.
Exit: 0 all passed, 1 failure, 3 passed but incomplete. API tests need `--allow-db-wipe` and a
database whose name contains `test`.

Which test for which change: [test matrix](references/test-matrix.md).
Report format: [template](assets/test-report-template.md).
