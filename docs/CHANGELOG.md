# Changelog

## 2026-12-17 — Data fix: B4 shaft centre height `h`, sizes 13–22

`src/data/md201.json` → `envelope_mm.B4`: the shaft centre height `h` for sizes 13–22 had been
copied from the B3 (three-stage) table. Corrected from the four-stage B4 dimension tables in
FLENDER MD 20.1 (2018), page 6/22 (sizes 13–18; PDF page 216) and page 6/24 (sizes 19–24;
PDF page 218), column "h ¹⁾" (permissible tolerance −1 mm):

| Size  | old h (mm) | new h (mm) |
|-------|-----------:|-----------:|
| 13/14 | 440        | 450        |
| 15/16 | 500        | 490        |
| 17/18 | 550        | 555        |
| 19/20 | 620        | 615        |
| 21/22 | 700        | 685        |

The other B4 values (a, b, H, h for sizes 5–12 and 23–28) were checked against pages 6/18,
6/20, 6/22, 6/24 and 6/26 and already agree. No code change was needed: geometry reads `h`
from the data (`src/sim/geartrain.js` wheel-size limit and bevel sizing, `src/model/gearUnit.js`
foot plane at −h and housing top at H−h, `src/main.js` model placement). `test:calc`,
`test:smoke` and `build` pass. B4 sizes 13 and 21 were checked in the cutaway and drivetrain views:
no gear interference.

Found while the Industrial Drive Academy project (`drive-academy/`) transcribed the tables
independently.
