# Kōlea Bay

A sun-drenched Hawaiian cove you can walk around in the browser. Three.js, Vite and
TypeScript — every mesh, texture and sound is generated at runtime, with no downloaded
assets.

**Play: https://qynl.github.io/3d-racing-game/**

## What is in it

- A procedurally generated cove: crescent beach, turquoise shallows that grade to deep
  water by true seabed depth, volcanic headlands, a sea-stack islet and green ridges.
- A coastal town: a curved main street with shops and verandas, a back lane and market,
  a hillside district climbing the slope, a plaza with a banyan, a church steeple and a
  water tower, plus a working waterfront with a 60 m pier, boathouse and lighthouse.
- Beach life: lifeguard tower, surf club, huts, umbrellas, boardwalk, tide pools, a
  half-buried rowboat, driftwood, footprints, a wrack line and dune grass.
- Around 200 coconut palms, broadleaf forest, scrub, hedged gardens and flowers.
- A third-person walker with procedural gait animation, sun hat and board shorts, plus
  a first-person mode (`V`).
- Ocean, sky and light: Gerstner waves with depth-true colour, shoreline foam, sun
  glitter, a procedural sky with cumulus, distance haze and an ACES-graded composite
  with bloom, grain and vignette.
- Procedural ambience: surf, wind, footsteps on sand and in water, birdsong.

## Controls

| Action     | Key                |
| ---------- | ------------------ |
| Walk       | `W` `A` `S` `D`    |
| Run        | `Shift`            |
| Jump       | `Space`            |
| Look       | Mouse (click)      |
| First person | `V`              |
| Mute       | `M`                |
| Pause      | `Esc`              |

Touch: on-screen stick plus drag to look.

## Development

```bash
npm install
npm run dev        # http://localhost:3002
npm run build      # typecheck + production build into dist/
npm run typecheck
```

Requires Node 20+.

## Deployment

`.github/workflows/deploy.yml` builds the project and publishes `dist/` to GitHub Pages
on every push to `main`. In the repository, set **Settings → Pages → Build and
deployment → Source** to **GitHub Actions**.

`vite.config.ts` uses `base: './'`, so the same build works from a project subpath, a
custom domain or `file://`.

## Licence

MIT.
