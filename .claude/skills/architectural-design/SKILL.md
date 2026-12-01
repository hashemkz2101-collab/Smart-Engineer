---
name: architectural-design
description: "Floor plan design: site dimensions and constraints, spaces, circulation, kitchen, services, stairs, dimension checks, options and plan review. Use for architectural layout tasks."
---

# Architectural design

No automatic design feature exists in the product yet. This skill governs how to design, check and
present plans, and how to build that capability.

## Principle

A language model proposes; geometry code and sourced rules decide. Never state that a plan meets
building regulations without a rule set that names its source, edition and jurisdiction, and a
review by a qualified professional. Do not invent minimum sizes or setbacks from memory.

## Procedure

1. Collect inputs: site polygon and units, north, access side, setbacks, floors, room programme,
   constraints. Ask for what is missing; never fill dimensions silently.
2. Record the applicable rules with their source. Unknown rules stay unchecked.
3. Produce two or three clearly different options as structured geometry (integer millimetres).
4. Run `scripts/check_rooms.py layout.json --rules rules.json`. Fix violations; list what was not
   checked.
5. Compare options with stated criteria and let the user edit. Keep each option as its own version.
6. Deliver dimensioned drawings only from the geometry (cad-bim-engineering).

Formats: [layout example](assets/layout.example.json), [rules example](assets/rules.example.json).
Exit codes: 0 pass, 1 violations, 2 invalid input, 3 incomplete (some checks not run).

Quality criteria and pipeline: [design pipeline](references/design-pipeline.md).

Script and file paths without `repo:` are relative to this skill's folder.
