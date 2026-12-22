# Redesign implementation plan

Spec: `../specs/2026-12-22-flender-redesign-design.md`

- [ ] 1. Rules, test first (`scripts/calc-test.mjs`): `optionBoard` returns ids
      backstop, aux, brake, cooling, lube, filter, heater, seal, sensors, lss, lantern, support; every variant has a status,
      EN/DE text and a patch made of `DEFAULTS` keys; `expertCheck` flags the cases in the spec.
- [ ] 2. Config: `backstopType`, `backstopSlip`, independent `brake`; auxiliary drive on H units is a warning, not an error.
- [ ] 3. Physics, test first: torque-limiting backstop holds below and slips above its limit; the brake holds a loaded
      conveyor without a backstop and opens on start.
- [ ] 4. 3-D: friction pack of the torque-limiting backstop, brake, off-line filter, ribbed housing, lighting, camera to part.
- [ ] 5. UI: start screen, options board, expert check, view rail, compact dashboard, light theme.
- [ ] 6. Smoke test, README, CHANGELOG, screenshots of H and B units, build.

Review focus: every type × every option builds without page errors; a variant that is blocked cannot be chosen; switching
type keeps a valid configuration; the start screen never covers deep links, capture or the film; German texts are complete.
