# Atmospheric Dispersion Simulator

A real-time, **fully client-side** atmospheric dispersion model for an industrial
chemical park. Pick a release scenario and a weather regime, and the app computes a
Gaussian-plume concentration field live in your browser, extracts ERPG hazard
contours, animates the plume over time, and reports per-settlement exposure and a
draft emergency-response protocol.

> **Portfolio demonstration — synthetic data.** The facility, companies, towns,
> monitoring stations, and weather presets are all **fictional and invented**.
> Nothing here represents a real facility, location, person, or measurement. The
> atmospheric physics is standard public-domain science; the inputs are made up.
> This is **not** a real hazard assessment.

## What it demonstrates

- **In-browser numerical model** — no server, no backend, no API. The dispersion
  field, contour extraction, settlement sampling, and protocol logic all run as
  vanilla JavaScript in the page. It deploys as a static site and runs offline.
- **A single shared concentration function** feeds *both* the map contours *and*
  the per-town exposure numbers, so the polygons and the tabulated values are
  always mutually consistent.
- **Live, interactive visualization** — Leaflet vector overlays, a time slider
  that animates the travelling plume, a wind rose, stability climatology, and
  synthetic air-quality monitoring time series.

## The science

A finite-duration ground-level "slug" Gaussian plume, advected downwind:

- **Briggs (1973) rural dispersion coefficients** for the crosswind/vertical
  spread (σy, σz) as a function of downwind distance.
- **Pasquill–Gifford stability classes (A–F)** selected per weather regime.
- **Mixing-height (BLH) capping** of the vertical Gaussian.
- A simple **dense-gas modifier** (e.g. bromine) that widens and flattens the plume.
- **ERPG-1/2/3 tiers** (converted ppm → µg/m³ at standard molar volume) drive the
  hazard contours, extracted via **`d3-contour` marching squares** and rendered as
  Leaflet GeoJSON polygons.

Stable nighttime inversions correctly produce the highest ground-level
concentrations; strong winds and deep convective mixing disperse the plume and
lower exposure.

## Stack

Vanilla JavaScript · [Leaflet](https://leafletjs.com/) · [D3](https://d3js.org/)
(`d3-contour`) — both vendored locally, so the app is self-contained with no CDN
dependency.

## Run locally

```bash
cd docs
python3 -m http.server 8000
# open http://localhost:8000/index.html
```

No build step. Any static file server (or opening `docs/index.html` directly)
works. The `docs/` folder is also what GitHub Pages serves as the live site.
