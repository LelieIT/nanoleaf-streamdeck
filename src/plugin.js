import streamDeck, { SingletonAction } from '@elgato/streamdeck';
import hid from './hid.js';
import { Desktop } from './desktop.js';
import * as render from './render.js';
import { Strips, appSource, usbSource } from './strips.js';

const ID = 'com.nanoleafusb.strips';
const POLL_MS = 4000;
const log = streamDeck.logger;

let strips; // de route die nu geldt: via de app of via USB
let routes;
const desktop = new Desktop(process.env.NANOLEAF_MCP_URL);
let mirroring = null;
const shown = new Map(); // zichtbare knoppen: id -> { action, settings, kind }

const defaults = {
  power: { target: 'all', mode: 'toggle' },
  brightness: { target: 'all', mode: 'up', value: 10 },
  color: { target: 'all', color: '#ff9a3c' },
  mirror: { mode: '4D' },
  dial: { target: 'all', step: 2 },
};

function draw({ action, settings: s, kind }) {
  const state = strips.state(s.target);
  const job = {
    power: () => action.setImage(render.powerKey(s.target, state)),
    brightness: () => action.setImage(render.brightnessKey(s.target, state, s.mode === 'set' ? `${s.value}%` : s.mode === 'up' ? '+' : '−')),
    color: () => action.setImage(render.colorKey(s.target, s.color, strips.holds(s.target, s.color))),
    mirror: () => action.setImage(render.mirrorKey(mirroring)),
    dial: () => action.setFeedback(render.dial(s.target, state, strips.list())),
  }[kind]();
  job.catch(e => log.warn(`Tekenen mislukt: ${e.message}`));
}
const drawAll = () => shown.forEach(draw);

function control(kind, handlers) {
  class Control extends SingletonAction {
    manifestId = `${ID}.${kind}`;
    #show(ev) {
      const item = { action: ev.action, settings: { ...defaults[kind], ...ev.payload.settings }, kind };
      shown.set(ev.action.id, item);
      draw(item);
    }
    onWillAppear(ev) { this.#show(ev); poll(); }
    onDidReceiveSettings(ev) { this.#show(ev); }
    onWillDisappear(ev) { shown.delete(ev.action.id); }
  }
  for (const [name, handler] of Object.entries(handlers)) {
    Control.prototype[name] = async function (ev) {
      try {
        await handler({ ...defaults[kind], ...ev.payload.settings }, ev);
      } catch (e) {
        log.error(`${kind}: ${e.message}`);
        await ev.action.showAlert();
        void poll();
      }
      drawAll();
    };
  }
  streamDeck.actions.registerAction(new Control());
}

control('power', { onKeyDown: s => strips.setPower(s.target, s.mode) });

control('brightness', {
  onKeyDown: s => (s.mode === 'set'
    ? strips.setBrightness(s.target, Number(s.value))
    : strips.changeBrightness(s.target, (s.mode === 'up' ? 1 : -1) * Number(s.value))),
});

control('color', {
  onKeyDown: async s => {
    if (strips.holds(s.target, s.color)) return strips.releaseColor(s.target);
    if (strips === routes.app) throw new Error('Vaste kleur werkt alleen als de Nanoleaf-app dicht is');
    await strips.setColor(s.target, s.color);
  },
});

control('mirror', {
  onKeyDown: async s => {
    if ((await desktop.status()).isRunning) {
      await desktop.stop();
      mirroring = false;
    } else {
      strips.releaseColor('all');
      await desktop.start(s.mode);
      mirroring = true;
    }
  },
});

control('dial', {
  onDialRotate: (s, ev) => strips.changeBrightness(s.target, ev.payload.ticks * Number(s.step)),
  onDialDown: s => strips.setPower(s.target, 'toggle'),
  // Tik op het scherm: beide -> strip 1 -> strip 2 -> beide
  onTouchTap: async (s, ev) => {
    const options = ['all', ...strips.list().map(x => x.number)];
    const target = options[(options.indexOf(s.target) + 1) % options.length];
    await ev.action.setSettings({ ...s, target });
    const item = shown.get(ev.action.id);
    if (item) item.settings.target = target;
  },
});

/** Staat de app open met MCP aan, dan gaat alles via de app en blijft USB met rust. Anders via USB. */
async function chooseRoute() {
  let next = 'usb';
  try {
    mirroring = !!(await desktop.status()).isRunning;
    await routes.app.scan();
    if (routes.app.pick().length) next = 'app';
  } catch {
    mirroring = null;
  }
  if (strips !== routes[next]) {
    routes.usb.releaseColor('all');
    strips = routes[next];
    log.info(`Route: ${next}`);
  }
  drawAll();
}

let polling = false;
let ready = false;
let wasBusy = false;
async function poll() {
  if (polling || !ready || !shown.size) return;
  polling = true;
  try {
    await chooseRoute();
    if (strips === routes.usb) await strips.scan();
    if (strips.busy !== wasBusy) log.info(`Ander programma stuurt de strips aan: ${wasBusy = strips.busy}`);
  } catch (e) {
    log.warn(`Zoeken mislukt: ${e.message}`);
  } finally {
    polling = false;
  }
}

const sendList = () => streamDeck.ui.sendToPropertyInspector({ strips: strips.list(), busy: strips.busy, app: strips === routes.app }).catch(() => {});
streamDeck.ui.onDidAppear(sendList);
streamDeck.ui.onSendToPlugin(async ev => {
  try {
    if (ev.payload.identify) await strips.identify(ev.payload.identify);
    if (ev.payload.swap) strips.swap();
  } catch (e) {
    log.error(e.message);
  }
  sendList();
});

// Eerst een lege lijst zodat knoppen meteen getekend worden, daarna de bewaarde volgorde.
let saved = {};
const make = (source, key) => {
  const route = new Strips(source, {
    order: saved[key],
    save: order => { saved = { ...saved, [key]: order }; streamDeck.settings.setGlobalSettings(saved).catch(() => {}); },
  });
  route.on('change', drawAll);
  return route;
};
const makeRoutes = () => {
  routes = { usb: make(usbSource(hid), 'order'), app: make(appSource(desktop), 'appOrder') };
  strips = routes.usb;
};
makeRoutes();
await streamDeck.connect();
saved = await streamDeck.settings.getGlobalSettings();
makeRoutes();
ready = true;
drawAll();
poll();
setInterval(poll, POLL_MS);
