# Universe

A cinematic space flight simulator for the browser. Suit up, walk the gantry and launch from the Cape. Dock with the International Space Station, board the warp ship *Meridian*, then go anywhere: slingshot into warp, fly through a wormhole, land on another world and drive across it, or fall into a black hole.

## Run it

**Windows:** install [Node 22+](https://nodejs.org), then double-click `start.bat`. Your browser opens at http://localhost:5173. The first start downloads what it needs and takes a few minutes.

**Mac and Linux**, with Python 3.11+ and Node 22+:

```bash
make setup
make dev        # open http://localhost:5173
```

`make serve` builds the frontend and serves everything from one process at http://localhost:8000. With Docker: `docker build -t universe . && docker run -p 8000:8000 universe`. `start.bat` runs the simulator without the Python service, so visits are not logged.

A computer with a dedicated graphics card is best. The simulator lowers its resolution, then its quality level, if frames run slow. If your laptop has two graphics chips, tell Windows to use the fast one for your browser (Settings > System > Display > Graphics).

## Controls

| Input | In the *Meridian* | On foot, in the rover or the *Sparrow* |
| --- | --- | --- |
| Drag | Steer | Look around |
| W A S D | Speed (W / S), steer (A / D) | Walk, drive or fly |
| Q / E | Roll | E: the highlighted button |
| Space | Stop | Jump, or climb in the *Sparrow* |
| Shift | | Run, or sink in the *Sparrow* |
| N, then J | Pick a destination, engage warp | |
| L | Land, go closer, enter a wormhole or black hole | |
| I | Walk around the ship | O: see it from outside, F: take the helm |
| C | Camera: chase, nose, orbit | V: helmet or driver's view |
| H, M | Hide the interface, mute | |

## What to do

- **Launch:** walk the access arm, climb aboard, ride to orbit and dock.
- **The ship:** six sections. Walk the bridge, observation deck, crew deck, hangar and field generator, or tour the outside.
- **Landing:** 19 worlds have ground to land on. Step out, drive the rover, then fly the *Sparrow* back to the hangar. Gas giants and stars can be flown close instead.
- **Wormholes:** eight gates in four pairs. The nearest circle Earth and Saturn.
- **Black holes:** all five can be entered.

## What is real

- **Real:** 40,000 star positions, distances to every named natural object, planet positions for 23 December 2026, NASA and USGS maps of ten worlds, NASA's models of the station, the rover and both spacesuits, light bending around black holes (non-rotating model) for a hovering or falling camera, light paths through a wormhole (Ellis model), and aberration, Doppler shift and time dilation below light speed.
- **Artist's impression:** the ground you walk on everywhere, which is generated rather than surveyed; planets outside the Solar System, and Uranus, Neptune, Saturn, Venus, Titan, Pluto, Ceres and Enceladus; the fine structure of nebulae and galaxies; background galaxies; stars that fill space beyond the catalogue.
- **Fiction:** warp drive, the wormholes, the *Meridian*, *Sparrow* and *Ascender*, and whatever lies past the centre of a black hole. The slingshot is far quicker and stronger than a real one. The launch is compressed from about nine minutes to 72 seconds.

The observable universe holds hundreds of billions of galaxies or more. This catalogue names 81 objects, eight of them invented wormholes; everything else you see is scenery. Adding more takes a few lines of YAML.

## Where things live

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Data and image credits are in [docs/CREDITS.md](docs/CREDITS.md).
