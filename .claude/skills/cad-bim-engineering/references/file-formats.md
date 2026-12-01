# File formats

Only DXF is implemented (backend). Other library names are candidates: confirm current license, version and abilities,
and record the evaluation, before adding one.

| Format | Candidate | Notes |
|---|---|---|
| DXF | `ezdxf` (Python, MIT) | In `repo:services/backend/app/modules/dxf_exchange`: export and import preview, text DXF only. No web UI; not checked in a CAD program |
| DWG | none chosen | Closed format. Evaluate licensed SDKs, open converters (check copyleft terms) and DXF-only; owner decides. Do not promise DWG |
| IFC | `IfcOpenShell` | Check license obligations; validate with an independent IFC viewer |
| PDF output | a PDF drawing library | Vector, true scale, page size, Persian shaping and RTL |
| PDF input | a PDF parser | Vector extraction is not reliable measurement; require scale confirmation |
| Excel | `openpyxl` | Keep formulas and source references for takeoff tables |
| Word | `python-docx` | Reports from templates |

## File system design

- Original file stored unchanged with hash, size, uploader and time.
- Parsed result is separate, versioned and linked to the original.
- An import report lists entity counts, skipped types, units found and assumptions.
- Imported geometry enters the model only after the user confirms scale and layers.

## Export acceptance

Round trip within tolerance, opens in a second application, units and layer names preserved,
Persian text readable.
