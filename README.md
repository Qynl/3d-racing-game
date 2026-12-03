# Kōlea Bay

**Walk it: https://qynl.github.io/3d-racing-game/**

A sun-drenched Hawaiian cove you can wander around in the browser. Turquoise water
that turns clear over the sand, a white beach, trade-wind palms, volcanic rock and a
low golden sun. Built with three.js and Vite; every mesh, texture and sound is
generated at runtime, so there are no downloaded assets.

This is a walking experience, not a racing game: the map and a player, nothing else.

## Controls

| Action       | Keyboard             |
| ------------ | -------------------- |
| Walk         | `W A S D` / arrows   |
| Run          | `Shift`              |
| Look         | Mouse (click to lock)|
| Jump         | `Space`              |
| First person | `V`                  |
| Mute         | `M`                  |
| Pause        | `Esc`                |

Touch devices get a joystick, a look-drag area, run and jump buttons.

## Run it

```bash
npm ci
npm run dev      # http://localhost:3002
npm run build    # typecheck + production build into dist/
```

## What is in the scene

- A baked heightfield island: wide sandy cove, western headland, green ridges, a
  shallow turquoise shelf and a deep-water drop-off.
- Ocean shaded from a depth texture: clear shallows, animated foam lines washing up
  the beach, sun glitter and a glitter path toward the horizon.
- Procedural sky dome with a low sun, drifting cumulus and cirrus.
- Five palm varieties with real frond geometry, swaying in a shared wind shader.
- Instanced grass, scrub, ferns, monstera, hibiscus and beach runners.
- Displaced volcanic boulders, sea stacks, driftwood, a surfboard, an outrigger canoe,
  a fire ring, shells and a sailboat on the horizon.
- A rigged, procedurally animated walker with walk, run, jump and wade cycles.
- Procedural sound: surf, wind, birds and footsteps, started on first interaction.

## Deploy

`.github/workflows/deploy.yml` builds the project and publishes `dist/` to GitHub
Pages on every push to `main`. The build uses `base: "./"`, so the same output also
runs from a subdirectory or straight off disk.
