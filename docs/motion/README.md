# Reentry in motion

These five original, interactive models share an orthographic Three.js renderer. The existing map, Journal cover, account forms, calculator ledger and market tiles remain in place.

## See them on the site

| Page | What to try |
| --- | --- |
| [Sign in](https://reentry.xn--pav-dma.tech/) | Signed out, change Appearance from Light to Dark. Watch the tram light the ravine, then focus a sign-in field to stop the scene. |
| [Rotterdam](https://reentry.xn--pav-dma.tech/#/globe?node=rotterdam) | Open the terminal below the port figures and choose Blue hour. The choreography illustrates container handling. Only the map and voyage panel report ship positions. |
| [Journal](https://reentry.xn--pav-dma.tech/journal) | The first semiconductor story in the current results carries a small animated chip. The whole illustration belongs to the article link. It follows the Journal’s reading motion preference. |
| [Buyback calculator](https://reentry.xn--pav-dma.tech/buyback-calculator) | Find the worked example. Switch from 100 shares to 110 and watch the maximum price fall. The press uses the public calculator model and fixed example independently of the visitor’s form inputs. |
| [Sector heatmap](https://reentry.xn--pav-dma.tech/#/markets?view=heatmap&map=sectors) | Sign in and scroll past the tiles. Inspect a roof, change the period, sort or replay. Height encodes absolute change. Roof signs and the current heatmap palette indicate direction. Sites stay fixed and empty sites have no visible reading. Table mode hides the scene. |

Drag horizontally or focus the canvas and use the arrow keys to rotate. Home resets the view. Escape closes an enlarged figure. Pause is remembered locally. Reduced motion starts each figure paused. Offscreen and hidden tabs stop rendering. Save-Data skips the entire enhancement. Add `?motion=0` before the URL fragment to omit the layer for a page or `?motion=1` to explicitly enable it.

## Local review

Use `npm run dev` and the same paths on `http://localhost:4173`. Run `npm run check`, `npm test` and `npm run build` for the application.

For the standalone gallery, run the following from the repository root.

```sh
node docs/motion/build.mjs /tmp/reentry-in-motion.html
```

Open the file in a browser. Use 1–5 to move between studies, **In context** for representative layouts and **Placement guide** for further ideas. This offline file contains its own fonts, models and assets. Its five-day market replay is synthetic. The sign-in mockup accepts no credentials.

## Rendering

The shared entry in `src/shared/motion-study.js` loads a small custom element. The element imports the player and selected model on first visibility. Each stage owns its materials, geometry, light and render targets. WebGL 2 provides projection, shadows, surface finishes, reflections and bloom. If the context is unavailable the illustrations retain their transparent WebP stills. The data-driven skyline yields to the original heatmap so a placeholder never stands in for current readings.
