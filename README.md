# Industrial Gearbox Engineering Simulator

**Helical (H) and bevel-helical (B) industrial gear units: an interactive 3-D training simulator built with Three.js and WebGL.**

> **Independent educational simulator inspired by FLENDER industrial gear units, not an official FLENDER engineering, maintenance or product-selection tool.**
>
> - It is not affiliated with, endorsed by or checked by Flender GmbH.
> - Catalogue values come from public documents and are cited. Everything else is labelled *calculated*, *illustrative* or *simulated*.
> - Do not use it to select, operate or maintain real equipment. For that, use the manufacturer's current catalogue, operating instructions (BA) and engineering support.

---

## Quick start

```bash
npm install          # also installs Playwright's Chromium (postinstall)
npm run dev          # → http://127.0.0.1:5175
```

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server on port 5175 |
| `npm run build` / `npm run preview` | Production build in `dist/` and a local preview |
| `npm run test:calc` | Engineering calculation checks: catalogue look-ups, selection procedure, kinematics, forces, bearing life, FFT, dynamic drive, backstop, auxiliary drive, energy balance |
| `npm run test:smoke` | Playwright end-to-end test: start screen, option cards, expert check, every gear unit type with every selectable option, every view and panel, backstop and aux scenarios, CSV export, language switch and film. It writes screenshots to `screenshots/`. Add `-- --part=views`, `panels` or `options` to run one part (the parts can run at the same time). `CHROMIUM_PATH=…` uses an installed Chromium |
| `npm run export:video` | Deterministic MP4 of the 109 s cinematic tour (see below) |

URL parameters:
- `?lang=de` — German
- `?view=cutaway` — open in that view: `external`, `cutaway`, `transparent`, `exploded`, `mesh`, `bearing`, `loadpath`, `lube`, `backstop`, `aux` or `drivetrain`
- `?cinematic` — play the tour on load
- `?noui` — 3-D only
- `?nostart` — skip the start screen (it is also skipped by every parameter that sets a view or a configuration)
- configuration keys, e.g. `?type=H3&size=9&iN=50`

## What is in the application

| Area | Contents |
|---|---|
| **Start screen** | Choose helical or bevel-helical, number of stages, size and nominal ratio next to the live 3-D model. Load and motor can be fitted to the unit automatically (P2 = P2N / 1.4, next IEC motor size). |
| **Options board** | One card per option: backstop (standard or torque-limiting), auxiliary drive (maintenance or load), holding brake, cooling, lubrication, filter, heater, seals, monitoring, output shaft, motor lantern, mounting. Each card says what the option does and when it is needed. Each variant is marked *Catalogue*, *On request* or *Not possible* for the chosen unit. Choosing one adds the part in 3-D and moves the camera to it. |
| **Expert check** | Reviews the selection: service factor, output speed, motor size, thermal capacity, cold start, runback, reversing, slip torque, auxiliary-drive rules, brake, support of hollow-shaft units, starting method and dust. Findings give the reason, the source and, where there is one, a button that applies the remedy. |
| **Configurator** | H1–H4 and B2–B4 types, catalogue sizes and nominal ratios. LSS designs S/V/C/H/D/K/F, mounting H/V, shaft arrangement and rotation, motor and start mode (DOL / VFD / FLUDEX fluid coupling), flexible couplings, bell housing, base frame, swing base, torque arm, backstop, auxiliary drive, cooling, lubrication, seals, condition monitoring. Catalogue mode accepts documented combinations only; generic mode allows any combination and labels it *illustrative*. |
| **3-D model** | Procedural PBR model with the housing in RAL 5015 and accessories in RAL 1003. Real involute helical and spiral-bevel tooth geometry is generated from module, tooth counts and helix/spiral angle. Bearings, seals, sump, oil level, fan, cowl, backstop and aux drive are modelled, plus motor, coupling and driven machine. Click any component for its name, function, material and failure mechanisms. |
| **11 view modes** | External · Cutaway (hatched section caps) · Transparent · Exploded · Gear mesh (per stage) · Bearings (sectioned, per bearing) · Shaft & load path (force arrows) · Lubrication flow (animated particles) · Backstop · Auxiliary drive · Complete drivetrain. Keys `1`–`9`, `0`, `D`. |
| **Operate** | Control desk with start, reverse, stop, aux on/off, power failure/restore, reset and E-STOP. Shows permissives and interlocks, application loads (conveyor, bucket elevator, kiln, crusher, cooling tower, roller table), VFD ramps and the event log. |
| **Gears & forces** | Kinematics, tooth counts, actual vs nominal ratio and rotation senses. Mesh forces Ft/Fr/Fa, bearing reactions, L10h (ISO 281 basic rating life with an *estimated* C), illustrative tooth-root and contact stress with ISO 6336 references (no compliance claim), and gear-mesh frequencies. |
| **Oil & heat** | Thermal capacity PG with factors f4–f7, MD 20.1 procedure and altitude. Live oil-temperature model, loss breakdown, power flow, oil type / ISO VG / level / filter / cleanliness and maintenance intervals. |
| **Monitoring** | Fault injection (pitting, scuffing, bearing defects, misalignment, low oil, failed cooler, clutch, speed monitor …). Simulated waveform and FFT with GMF, sidebands and bearing defect frequencies; symptoms table. |
| **Selection** | MD 20.1 selection procedure: service factors f1/f2/f3, peak torque, thermal check. Lists catalogue candidates and **never invents a designation**: when nothing fits, it shows the specification to send to the manufacturer. |
| **Learn** | 15 predict-then-run experiments, each measured on the live simulator. Also a 12-question quiz, LOTO and installation/maintenance checklists, a nameplate trainer (manual entry, local-only photo preview, designation decoder, no invented serial numbers) and sources. |
| **Live strip** | Start/stop, live KPIs and a chart on demand (speed, torque, power, temperatures, motor current proxy) with CSV export. The CSV header carries the disclaimer. |
| **Levels and language** | Beginner / Intermediate / Advanced hide or show detail. EN / DE throughout. |
| **Cinematic** | 15 scenes, 109 s, captioned, driving the real simulator (start, run, stop with backstop, aux drive …). |

## Video export

```bash
npm run export:video                                         # 1920×1080, 30 fps, landscape, no UI, EN
npm run export:video -- --res 4k --fps 60                    # 3840×2160 @ 60 fps
npm run export:video -- --orientation portrait               # 1080×1920
npm run export:video -- --ui                                 # include the application UI
npm run export:video -- --lang de --out exports/tour-de.mp4
npm run export:video -- --seconds 10                         # quick check
```

The page runs in capture mode with no `requestAnimationFrame` loop. For every frame, the exporter calls `window.__capture.frame(fps)`. That advances the simulator (fixed 400 Hz sub-steps, seeded random numbers), the camera tweens and the captions by exactly `1/fps`. The exporter then screenshots the page and pipes the frame into FFmpeg (`ffmpeg-static`, H.264, yuv420p, `+faststart`). Output is therefore frame-identical on every run, however fast the machine is. 4K is rendered at device scale factor 2, so captions and labels keep their designed proportions. Runs at about 1 s per film second at Full HD on Apple-silicon hardware WebGL.

## Data provenance

Every displayed value has a tag:
- **Catalogue**: taken from a cited public document.
- **Calculated**: derived from catalogue data with a shown formula.
- **Illustrative**: a plausible engineering approximation, not manufacturer data.
- **Simulated**: output of the dynamic model.

Sources:
- **FLENDER Catalog MD 20.1 (Edition 2018)**, helical and bevel-helical gear units. Used for:
  - type designations and LSS design letters, mounting positions, sizes and nominal ratio series
  - nominal output torques T2N, thermal capacities PGA–PGD
  - factors f1–f7, F1–F3 tables, the selection procedure and its worked example
  - shaft dimensions, oil quantities, weights and main envelope dimensions (`src/data/md201.json`, `src/data/catalog.js`)
- **FLENDER BA 5010 / BA 5011 (Edition 07/2022)**, operating instructions. Used for:
  - backstop and auxiliary-drive rules (maintenance drive under no-load only; speed monitoring; overrunning clutch)
  - lubrication and maintenance intervals, and safety notes
- **FLENDER MD 20.2 (Edition 2008)**: arrangement, envelope and motor sizes of auxiliary drives on B3 units.
- **FLENDER operating instructions B3.A, §3.8**: principle of the torque-limiting backstop.
- **flender.com, bucket elevator drives page**: application context for the auxiliary drive and backstop.
- **three.js examples**: rendering techniques (clipping planes, PMREM environment, instancing).

**Not from the manufacturer (illustrative):**
- Torque-limiting backstop (slip torque, plates and springs) and holding brake (braking torque = 2 · motor rated torque, disc and caliper size).
- The off-line filter unit shown on splash-lubricated gear units.
- Internal tooth counts, modules, bearing types and sizes, shaft layouts and component shapes. They are synthesised to match the nominal ratio within catalogue tolerance and to fit the published envelope.
- The efficiency/loss split, inertias, motor curves, fluid-coupling characteristic and application load models.
- Vibration signals, stresses and bearing load ratings. Stresses are textbook estimates, not FEA and not an ISO 6336 rating.
- Envelopes of sizes without catalogue dimension data, which are scaled and flagged.

**Thermal model assumption.** Each configuration is calibrated so that the oil reaches about 100 °C at 20 °C ambient when it transmits its catalogue thermal capacity PG at rated speed. Heat flow is Q_out = k·(T_oil − T_amb), with C from oil mass and housing mass. The fan cooling coefficient scales with shaft speed. Altitude and failed coolers reduce k. Where no PG is catalogued for a type/cooling combination, PG is estimated and flagged.

## Project layout

```
src/
  data/       catalog.js + md201.json — cited catalogue data and look-ups
  sim/        physics.js (DriveSim), geartrain.js, forces.js, selection.js, vibration.js
  model/      gearGeometry.js (involute/bevel teeth), gearUnit.js, drivetrain.js, materials.js, componentInfo.js
  views/      viewController.js — 11 view modes, clipping, camera presets
  viz/        overlays.js — labels, force arrows, lubrication particles
  ui/         ui.js, startScreen.js, optionCards.js, panels/*, chart.js, nameplate.js, dom.js
  cinematic/  cinematic.js — 15-scene tour
  app/        config.js (defaults, validation, derived data), options.js (option rules), expert.js (expert check)
scripts/      calc-test.mjs, smoke-test.mjs, export-video.mjs, lib/server.mjs
```

## Safety note

The backstop, auxiliary-drive, LOTO and maintenance content is for training awareness only. The simulator deliberately offers no procedure for bypassing, releasing or defeating a backstop, interlock or speed monitor. Always follow the operating instructions supplied with the actual equipment and your site's safety rules.
