import './style.css';
import { StormAudio } from './audio/audio';
import { approach, clamp, lerp, type Vec3 } from './math';
import { OceanEngine } from './ocean/engine';
import { peakPeriod } from './ocean/spectrum';
import { Camera, VIEWS, type View } from './renderer/camera';
import { Particles } from './renderer/particles';
import { Renderer, type Detail } from './renderer/renderer';
import { Wake } from './renderer/wake';
import { Input } from './ui/input';
import { drawSpectrum } from './ui/spectrum-graph';
import { Destroyer } from './vessels/destroyer';
import { Helicopter } from './vessels/helicopter';
import { Yacht } from './vessels/yacht';
import { lightFor } from './weather/light';
import { Lightning } from './weather/lightning';
import { beaufortName, knotsToBeaufort, KNOT, PRESETS, seaOf, skyOf, windVector, type SeaPreset, type Weather } from './weather/weather';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function fail(message: string): void {
  $('failure-text').textContent = message;
  $('failure').hidden = false;
}
$('failure-reload').onclick = () => location.reload();

const query = new URLSearchParams(location.search);

/** Software renderers and small devices start with fewer waves. */
function chooseDetail(): Detail {
  const asked = query.get('detail');
  if (asked === 'high' || asked === 'low') return asked;
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(name) || navigator.hardwareConcurrency < 6 || matchMedia('(pointer: coarse)').matches
    ? 'low'
    : 'high';
}

function start(): void {
  let canvas = $<HTMLCanvasElement>('view');
  let detail = chooseDetail();
  let renderer = new Renderer(canvas, detail);

  const preset = PRESETS[1]!;
  /** What the sliders say. */
  const wanted: Weather = { ...preset };
  /** What the sky shows, which follows within seconds. */
  const now: Weather = { ...preset };

  const destroyer = new Destroyer();
  const yacht = new Yacht();
  const helicopter = new Helicopter();
  const vessels = [destroyer, yacht, helicopter] as const;
  let vessel: (typeof vessels)[number] = destroyer;

  let ocean = new OceanEngine(detail === 'high' ? 256 : 128, seaOf(wanted), fail, 100);
  ocean.request(1 / 60, wanted.chop);

  const camera = new Camera();
  const wake = new Wake();
  const particles = new Particles();
  const lightning = new Lightning();
  const audio = new StormAudio();
  const input = new Input($('pad'));

  let afloat = false;
  let photo = false;
  let soundOn = true;
  let searchlight = true;
  let seaChanged = false;
  let pending = 0;
  let clock = 0;
  const drift: [number, number] = [0, 0];

  const placeVessel = (): void => {
    const [x, , z] = vessel.origin;
    // The wind comes over the quarter, which suits the yacht and shows the sea from its best side.
    vessel.place(x, z, afloat ? vessel.heading : ((wanted.windFrom + 125) * Math.PI) / 180, ocean.water);
    wake.clear();
    particles.clear();
    camera.reset(vessel, renderer.model(vessel.id));
  };

  // Controls

  const changeSea = (): void => {
    seaChanged = true;
    showSettings();
  };
  const applyPreset = (p: SeaPreset): void => {
    Object.assign(wanted, p);
    changeSea();
  };
  const chooseVessel = (index: number): void => {
    const next = vessels[index]!;
    if (next === vessel) return;
    next.body.position = [...vessel.body.position];
    next.body.orientation = [...vessel.body.orientation];
    vessel = next;
    placeVessel();
    showChoices();
  };
  const chooseView = (view: View): void => {
    camera.setView(view, vessel);
    showChoices();
  };

  const choice = (parent: string, label: string, act: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = act;
    $(parent).append(button);
    return button;
  };
  const seaButtons = PRESETS.map((p) => choice('seas', p.name, () => applyPreset(p)));
  const vesselButtons = ['Destroyer', 'Yacht', 'Helicopter'].map((name, i) => choice('vessels', name, () => chooseVessel(i)));
  const viewButtons = VIEWS.map((v) => choice('views', { chase: 'Chase', orbit: 'Orbit', bridge: 'Bridge' }[v], () => chooseView(v)));

  function showChoices(): void {
    vesselButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(vessels[i] === vessel)));
    viewButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(VIEWS[i] === camera.view)));
    $('t-vessel').textContent = vessel.name;
    $('heave-label').textContent = vessel === helicopter ? 'Altitude' : 'Heave';
    $('throttle-label').textContent = vessel === yacht ? 'Sail power' : vessel === helicopter ? 'Cyclic' : 'Throttle';
    document.body.dataset.vessel = vessel.id;
  }

  const sliders = [
    ['wind', 'knots', (v: number) => `${v.toFixed(0)} kn`],
    ['dir', 'windFrom', (v: number) => `${v.toFixed(0)}°`],
    ['chop', 'chop', (v: number) => v.toFixed(2)],
    ['sun', 'sunElevation', (v: number) => `${v.toFixed(0)}°`],
    ['glow', 'glow', (v: number) => v.toFixed(2)],
  ] as const;
  for (const [id, key] of sliders) {
    $<HTMLInputElement>(`s-${id}`).oninput = (e) => {
      wanted[key] = Number((e.target as HTMLInputElement).value);
      changeSea();
    };
  }
  function showSettings(): void {
    for (const [id, key, format] of sliders) {
      $<HTMLInputElement>(`s-${id}`).value = String(wanted[key]);
      $(`o-${id}`).textContent = format(wanted[key]);
    }
    seaButtons.forEach((b, i) => {
      const p = PRESETS[i]!;
      b.setAttribute('aria-pressed', String(sliders.every(([, key]) => wanted[key] === p[key])));
    });
  }

  const flashes = $<HTMLInputElement>('s-flash');
  flashes.checked = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lamp = $<HTMLInputElement>('s-lamp');
  lamp.onchange = () => (searchlight = lamp.checked);

  const detailSelect = $<HTMLSelectElement>('s-detail');
  detailSelect.value = detail;
  detailSelect.onchange = () => {
    detail = detailSelect.value as Detail;
    // A new canvas, because the old one keeps its context until it is collected.
    const next = canvas.cloneNode() as HTMLCanvasElement;
    canvas.replaceWith(next);
    renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas = next;
    renderer = new Renderer(canvas, detail);
    listen();
    const old = ocean;
    ocean = new OceanEngine(detail === 'high' ? 256 : 128, seaOf(wanted), fail, old.time);
    old.dispose();
    ocean.request(1 / 60, now.chop);
    scaling = 1;
    afloat = false;
  };

  const fold = $('fold');
  fold.onclick = () => {
    const open = fold.getAttribute('aria-expanded') !== 'true';
    fold.setAttribute('aria-expanded', String(open));
    fold.textContent = open ? 'Hide readings' : 'Show readings';
    $('readings').hidden = !open;
  };
  const tune = $('tune');
  tune.onclick = () => {
    const open = tune.getAttribute('aria-expanded') !== 'true';
    tune.setAttribute('aria-expanded', String(open));
    $('settings').hidden = !open;
  };

  const sound = $('sound');
  const showSound = (): void => sound.setAttribute('aria-pressed', String(audio.running || (soundOn && audioStarted)));
  let audioStarted = false;
  const wakeAudio = (): void => {
    if (!soundOn) return;
    audio.start();
    audioStarted = true;
    showSound();
  };
  const toggleSound = (): void => {
    soundOn = !(soundOn && audioStarted);
    audio.setMuted(!soundOn);
    wakeAudio();
    showSound();
  };
  sound.onclick = toggleSound;
  addEventListener('pointerdown', (e) => {
    if (!sound.contains(e.target as Node)) wakeAudio();
  });

  const fov = $<HTMLInputElement>('p-fov');
  const exposure = $<HTMLInputElement>('p-exposure');
  const setPhoto = (on: boolean): void => {
    photo = on;
    $('hud').hidden = on;
    $('photo-bar').hidden = !on;
    fov.value = '50';
    exposure.value = '0';
    camera.fov = 50;
    if (on && camera.view !== 'bridge') chooseView('orbit');
    (on ? $('p-save') : canvas).focus({ preventScroll: true });
  };
  $('photo').onclick = () => setPhoto(true);
  $('p-close').onclick = () => setPhoto(false);
  // To the right is closer.
  fov.oninput = () => (camera.fov = 105 - Number(fov.value));
  let save = false;
  $('p-save').onclick = () => (save = true);

  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'KeyM') return toggleSound();
    wakeAudio();
    if (e.code === 'KeyP') return setPhoto(!photo);
    if (e.code === 'Escape' && photo) return setPhoto(false);
    if (e.code === 'KeyC') return chooseView(VIEWS[(VIEWS.indexOf(camera.view) + 1) % VIEWS.length]!);
    if (photo) return;
    if (/^Digit[1-4]$/.test(e.code)) applyPreset(PRESETS[Number(e.code[5]) - 1]!);
    else if (e.code === 'KeyV') chooseVessel((vessels.indexOf(vessel) + 1) % vessels.length);
    else if (e.code === 'KeyL') searchlight = lamp.checked = !lamp.checked;
    else if (e.code === 'KeyH') fold.click();
  });

  function listen(): void {
    const pointers = new Map<number, [number, number]>();
    const spread = (): number => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    canvas.addEventListener('pointermove', (e) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const before = spread();
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 1) camera.drag(e.clientX - last[0], e.clientY - last[1]);
      else camera.wheel((before - spread()) * 4);
    });
    for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => pointers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      camera.wheel(e.deltaY * (e.deltaMode === 1 ? 30 : 1));
    }, { passive: false });
    const own = renderer;
    canvas.addEventListener('webglcontextlost', () => {
      if (own === renderer) fail('The graphics card dropped the picture. Reload to start again.');
    });
  }
  listen();

  // Readings

  const show = (id: string, value: number, digits: number): void => {
    const el = $(`t-${id}`);
    el.dataset.value = String(value);
    const text = value.toFixed(digits);
    el.textContent = Number(text) === 0 ? (0).toFixed(digits) : text;
  };
  let fps = 60;
  let readAt = 0;
  const showReadings = (): void => {
    const beaufort = knotsToBeaufort(now.knots);
    const wind = now.knots * KNOT;
    const t = vessel.telemetry();
    $('t-beaufort').textContent = `Force ${Math.round(beaufort)}`;
    $('t-beaufort').dataset.value = String(beaufort);
    $('t-name').textContent = beaufortName(beaufort);
    show('hs', ocean.hs, 1);
    show('tp', peakPeriod(wind), 1);
    show('wind', now.knots, 0);
    show('speed', t.knots, 1);
    show('heading', t.heading, 0);
    show('pitch', t.pitch, 1);
    show('roll', t.roll, 1);
    show('heave', t.heave, 1);
    show('throttle', vessel.throttle * 100, 0);
    show('fps', fps, 0);
    if (!$('readings').hidden) drawSpectrum($<HTMLCanvasElement>('spectrum'), wind);
  };

  // The loop

  /** Share of full resolution. Falls when frames take too long and recovers slowly. */
  let scaling = 1;
  let slow = 0;
  let quick = 0;
  const govern = (dt: number): void => {
    const rate = 1 / dt;
    slow = rate < 48 ? slow + dt : 0;
    quick = rate > 57 ? quick + dt : 0;
    if (slow > 0.8 && scaling > 0.4) {
      scaling = Math.max(0.4, scaling * 0.85);
      slow = 0;
    } else if (quick > 12 && scaling < 1) {
      scaling = Math.min(1, scaling * 1.1);
      quick = 0;
    }
  };

  /** One moment of sea, and everything that floats on it. */
  const advance = (): void => {
    const dt = ocean.dt;
    if (!afloat) {
      placeVessel();
      // Under way from the start.
      vessel.throttle = 0.5;
      afloat = true;
    }
    const [wx, wz] = windVector(now);
    const wind: Vec3 = [wx * now.knots * KNOT, 0, wz * now.knots * KNOT];
    vessel.step(dt, ocean.water, input.read(), wind);
    wake.update(vessel, ocean.time, dt, vessel === helicopter ? helicopter.clearance : null);
    if (vessel === helicopter) particles.fromRotor(vessel.origin[0], vessel.origin[2], helicopter.clearance, ocean.water, dt);
    else particles.fromHull(vessel, ocean.water, dt);
    particles.fromCrests(camera.eye, wind, ocean.hs, ocean.water, dt);
    particles.step(dt, wind);
  };

  const ease = (dt: number): void => {
    const k = approach(1.1, dt);
    for (const key of ['knots', 'chop', 'sunElevation', 'glow'] as const) now[key] = lerp(now[key], wanted[key], k);
    for (const key of ['windFrom', 'sunAzimuth'] as const) {
      const gap = ((wanted[key] - now[key] + 540) % 360) - 180;
      now[key] = (now[key] + gap * k + 360) % 360;
    }
  };

  let last = performance.now();
  const frame = (at: number): void => {
    requestAnimationFrame(frame);
    const real = clamp((at - last) / 1000, 0.001, 1);
    last = at;
    fps = lerp(fps, 1 / real, 1 - Math.exp(-real * 3));
    govern(real);
    const dt = Math.min(real, 0.1);

    if (seaChanged) {
      ocean.setSea(seaOf(wanted));
      seaChanged = false;
    }
    if (!photo) pending += dt;
    if (ocean.take()) {
      renderer.upload(ocean);
      advance();
    }
    if (ocean.idle && pending > 0) {
      ocean.request(Math.min(pending, 0.1), now.chop);
      pending = 0;
    }
    if (!afloat) return;

    const beaufort = knotsToBeaufort(now.knots);
    const sky = skyOf(beaufort);
    const [wx, wz] = windVector(now);
    const speed = now.knots * KNOT;
    if (!photo) {
      clock += dt;
      ease(dt);
      drift[0] = (drift[0] - wx * (0.0006 + speed * 0.00022) * dt) % 1;
      drift[1] = (drift[1] - wz * (0.0006 + speed * 0.00022) * dt) % 1;
      for (const distance of lightning.step(dt, sky.lightning && flashes.checked, camera.bearing)) audio.thunder(distance);
    }

    const ratio = Math.min(devicePixelRatio, detail === 'high' ? 1.5 : 1) * scaling;
    renderer.resize(Math.max(1, Math.round(innerWidth * ratio)), Math.max(1, Math.round(innerHeight * ratio)));
    camera.update(photo ? 1 : dt, innerWidth / innerHeight, vessel, renderer.model(vessel.id), ocean.water);
    const light = lightFor(now.sunElevation, now.sunAzimuth, sky.cover, sky.storm);
    renderer.draw({
      ocean, time: clock, camera, vessel, light, wake, particles, drift, searchlight,
      wind: [wx * speed, 0, wz * speed],
      cover: sky.cover, storm: sky.storm, rain: sky.rain,
      glow: now.glow,
      foam: 1,
      flash: flashes.checked ? lightning.flash : 0,
      strike: lightning.strike,
      exposure: light.exposure * 2 ** (photo ? Number(exposure.value) : 0),
    });
    if (save) {
      save = false;
      // Read before the browser clears the canvas.
      canvas.toBlob((blob) => {
        if (!blob) return fail('The picture could not be saved.');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `tempest-force-${Math.round(beaufort)}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      }, 'image/png');
    }

    audio.update({
      beaufort, hs: ocean.hs, rain: sky.rain, vessel: vessel.id, throttle: vessel.throttle,
      speed: Math.abs(vessel.speed), paused: photo,
      slam: clamp(Math.max(...vessel.buoyancy.states.map((s) => s.impact)) / 8, 0, 1),
    });
    if (at - readAt > 120) {
      readAt = at;
      showReadings();
    }
  };

  showChoices();
  showSettings();
  requestAnimationFrame(frame);
}

try {
  start();
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}
