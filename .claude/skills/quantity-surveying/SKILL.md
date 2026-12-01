---
name: quantity-surveying
description: "Quantity takeoff and cost estimates: areas, volumes, lengths, materials, waste factors, tables, CAD/BIM extraction. Use for takeoff, bill of quantities or pricing requests."
---

# Quantity surveying

The product has no takeoff or cost module yet. The bundled script computes a limited set of
quantities from a model JSON.

## Rules

- Every quantity traces to element ids, a formula and the model version.
- Prices, waste factors and productivity come from a data file with source and date. Never assume
  a number; leave it missing and say so.
- Keep net quantity, waste and priced quantity as separate columns.
- Loose drawing lines are not building elements. Do not turn them into walls without confirmation.
- Results are drafts for review by an estimator.

## Procedure

1. Confirm the input model, units and scope.
2. Run `scripts/takeoff.py model.json --out takeoff.json --csv takeoff.csv`, adding
   `--rates rates.json` only with sourced data.
3. Read the warnings and report them with the table.
4. Reconcile a sample by hand or against drawings before use.

Rate file format: [rates example](assets/rates.example.json).
Method, assumptions and limits: [takeoff method](references/takeoff-method.md).

Script and file paths without `repo:` are relative to this skill's folder.
