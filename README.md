# Universe

A cinematic space flight simulator for the browser. Launch from the Cape, dock with the International Space Station, board the warp ship *Meridian*, then fly anywhere: by hand at any speed up to 20 million light-years a second, or by warp jump to a planet, star, nebula, black hole or galaxy.

## Run it

You need Python 3.11+ and Node 22+.

```bash
make setup
make dev        # open http://localhost:5173
```

`make serve` builds the frontend and serves everything from one process at http://localhost:8000. With Docker: `docker build -t universe . && docker run -p 8000:8000 universe`.

A computer with a dedicated or recent integrated GPU is best. The simulator lowers its resolution, then its quality level, if frames run slow.

## Controls

| Input | Does |
| --- | --- |
| Drag, arrows, A / D | Steer |
| W / S, mouse wheel | Speed up, slow down |
| Q / E | Roll |
| Space or X | Stop |
| N, then J | Pick a destination, engage warp |
| C | Camera: chase, nose, orbit |
| H, M | Hide the interface, mute |

## What is real

- **Real:** 40,000 star positions, distances to every named object, planet positions for 23 December 2026, NASA and USGS maps of ten worlds, light bending around black holes (non-rotating model), and aberration, Doppler shift and time dilation below light speed.
- **Artist's impression:** surfaces of planets outside the Solar System, and Uranus, Neptune, Saturn, Venus, Titan, Pluto, Ceres and Enceladus; the fine structure of nebulae and galaxies; background galaxies; stars that fill space beyond the catalogue.
- **Fiction:** warp drive, the *Meridian* and the *Ascender* rocket. The launch is compressed from about nine minutes to 72 seconds.

The observable universe holds hundreds of billions of galaxies or more. This catalogue names 73 objects; everything else you see is scenery. Adding more takes a few lines of YAML.

## Where things live

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Data and image credits are in [docs/CREDITS.md](docs/CREDITS.md).
