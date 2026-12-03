# Kōlea Bay

**▶ Play: https://qynl.github.io/3d-racing-game/**

A sun-drenched Hawaiian cove you can walk around in the browser. One continuous island:
a crescent beach, a village main street, a hillside neighbourhood, a working pier and a
lighthouse on the headland — all procedural, no downloaded assets.

Built with three.js, TypeScript and Vite. Every mesh, texture, shader and sound is
generated at runtime.

## Controls

| Action       | Keyboard             | Touch                    |
| ------------ | -------------------- | ------------------------ |
| Walk         | `W A S D` / arrows   | on-screen stick          |
| Run          | `Shift`              | RUN button               |
| Jump         | `Space`              | JUMP button              |
| Look         | mouse (click to lock) | drag                     |
| First person | `V`                  | —                        |
| Sound        | `M`                  | —                        |

## Local development

```bash
npm ci
npm run dev      # http://localhost:3002
npm run build    # typecheck + production build into dist/
```

## Deployment

`.github/workflows/deploy.yml` builds the site and publishes `dist/` to GitHub Pages on
every push to `main`. The build uses a relative base, so it also works from a subpath or
straight off disk.
