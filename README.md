# Tempest: Spectral Ocean

Sail a destroyer, a racing yacht or a rescue helicopter through a simulated sea, from flat calm to a hurricane, in your
browser.

**[Open it](https://yassinsolim.github.io/tempest-ocean-web/)**. It needs WebGL2, which current desktop and phone browsers
have.

![A stealth destroyer in a strong gale at sunset](docs/gale.jpg)

| | |
| --- | --- |
| ![Calm sea at golden hour](docs/calm.jpg) | ![The yacht in trade winds](docs/yacht.jpg) |
| ![The destroyer in a hurricane](docs/hurricane.jpg) | ![The helicopter's searchlight over hurricane seas](docs/helicopter.jpg) |

## Controls

| Key | Does |
| --- | --- |
| `W` `S` | Throttle. Sail power on the yacht, forward and back in the helicopter |
| `A` `D` | Steer |
| `R` `F` | Climb and descend, helicopter only |
| `1` to `4` | Golden Glass, Trade Winds, North Sea Gale, Category-5 Hurricane |
| `V` | Next vessel |
| `C` | Chase, orbit or bridge camera |
| `P` | Photo mode: the sea stands still and you can save a PNG |
| `L` `M` `H` | Searchlight, sound, readings |

Drag to look around and scroll to zoom. Touch screens get buttons. **Tune** has sliders for wind, wave choppiness, sun and
glow, and a switch that turns lightning flashes off. Flashes start off if your system asks for reduced motion.

## How it works

**Waves.** A [JONSWAP spectrum](https://en.wikipedia.org/wiki/JONSWAP) says how much energy the wind gives to each
wavelength. Three square patches of sea (1499 m, 211 m and 29 m wide) share the wavelengths between them. Each holds up to
256 × 256 waves, which travel at the deep-water speed `ω = √(g·k)`. Every frame, an inverse FFT per patch, each in its own
worker, turns them into a surface. Horizontal displacement pinches the crests, and foam appears where the surface starts
to fold over itself (where the Jacobian of that displacement gets small).

**Vessels.** Each hull is a set of vertical columns that float by Archimedes' principle in the same surface that is drawn.
Lift, drag, thrust, sail force and rudder act on one rigid body, so pitch, roll and heave follow from the waves.

**Picture.** The sea is drawn with Fresnel reflection of a computed sky, sun glitter from the slope statistics, light that
turns green on its way through thin crests, wakes, spray and rain. There are no image, model or sound files: everything
is computed, including the audio.

### What is not exact

- Waves do not feel the vessels. Wakes and rotor wash are drawn on the surface, and nothing floats on them.
- Crests cannot curl over and fall. Breaking shows only as foam and spray.
- The Beaufort scale ends at 12, which starts at 64 knots. The hurricane preset blows at 68 knots and the slider ends at 70.
  A real category 5 storm has more than 137.
- The sea assumes 450 km of open water upwind, and deep water everywhere.
- Hull sizes, damping and engine power are plausible values, not those of real ships.

## Slower devices

Phones, computers with few cores and software renderers start at low detail (128 × 128 waves per patch). You can change it
under **Tune**. If frames take too long, the picture is drawn at a lower resolution until they do not.

## Development

```sh
npm ci
npm run dev
npm test            # wave physics, buoyancy and vessels
npm run build
npx playwright install chromium
npm run test:e2e    # drives the built page
```

Set `GPU=1` to run the browser tests on a real graphics card, which also checks the frame rate. Set `LIVE_URL` to test a
deployed copy.

## License

[MIT](LICENSE)
