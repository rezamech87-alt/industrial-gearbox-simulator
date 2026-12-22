# Redesign: helical and bevel-helical gear units (classic MD 20.1 series)

Status: approved 2026-12-22.

## Goal
Make the simulator behave like a session with an application engineer: choose a gear unit, fit the options that matter
(backstop, auxiliary drive, brake, cooling, lubrication, seals, shafts, supports), see each part on the 3-D model and get
engineering advice on the selection.

## Decisions
- **Series:** classic H/B units of MD 20.1 (2018), because all data already in the repo comes from it. FLENDER ONE was
  considered and rejected: its data would have to be invented.
- **Start screen:** family → stages → size → ratio. Skipped for deep links, capture and the film.
- **Options board:** one card per option with purpose, when it is needed, and per variant a status:
  `documented` (in MD 20.1 / MD 20.2 / BA 5010), `request` (possible, but not confirmed for this unit), `blocked` (reason given).
  Choosing a variant changes the model and moves the camera to the part.
- **Expert check:** rules that return ok / info / warn / error, the reason, the source and, where it is safe, a one-click fix.
- **Auxiliary drive on helical units:** possible, but `request`; the documents only confirm B3 horizontal.
- **Torque-limiting backstop:** sprag backstop + friction brake whose slip torque is set by springs, used e.g. for twin
  drives (Flender B3.A operating instructions §3.8). `request`. The slip torque in the model is illustrative.
- **Holding brake:** independent of the auxiliary drive; spring-applied, released while a motor is energised. Torque illustrative.
- **3-D:** neutral tone mapping so RAL 5015 looks like RAL 5015, light studio, ribbed cast housing, uncovered model.
- Calculations, EN/DE, training section and film stay. No invented manufacturer data: unconfirmed values carry a label.

## Modules
- `src/app/options.js` – `optionBoard(cfg, d)`; pure data and rules, no DOM.
- `src/app/expert.js` – `expertCheck(cfg, d)`; pure rules, no DOM.
- `src/ui/startScreen.js`, `src/ui/panels/configure.js` – presentation only.
- `src/sim/physics.js` – slip limit of the backstop, holding brake.
