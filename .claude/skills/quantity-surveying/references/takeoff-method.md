# Takeoff method

| Item key | Formula | Unit |
|---|---|---|
| `wall_length_m` | centreline length | m |
| `wall_face_area_m2` | length × height (one face) | m² |
| `wall_volume_m3` | length × thickness × height | m³ |
| `site_area_m2` | shoelace area of the boundary | m² |
| `site_perimeter_m` | sum of boundary edges | m |

Walls are grouped by level, thickness, height and approval status. Quantities are rounded to
0.001 only in output; sums use unrounded decimals.

## Limits

- Wall junction overlaps are not deducted. Doors and windows (model v6) are counted and their area
  (width x height) is measured per level, but they are not deducted from the wall quantities. Slabs,
  columns and materials do not exist in the model, so they are not measured.
- Validate the model with the repository's model checks first; the script checks only what it uses.
- Drawings are ignored and counted in a warning.

## Cost

`priced quantity = net × (1 + waste_factor)`, `amount = priced quantity × unit_price`. A rate
applies to an item key. Missing price or waste factor leaves the amount empty. `meta` must give
`currency`, `date` and `source`.

## CAD and BIM link

When objects such as openings and materials are added to the model, extend the item keys and add
golden tests before reporting them.
