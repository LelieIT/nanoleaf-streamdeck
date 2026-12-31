import { EventEmitter } from 'node:events';
import { CMD, PID, VID, decode, encode, parseHex, solid, toPct, toRaw } from './protocol.js';

const REPLY_MS = 250;
const ATTEMPTS = 3;
const HOLD_MS = 1000;
const wait = ms => new Promise(r => setTimeout(r, ms));

const LISTEN_MS = 150;
const FRESH_MS = 5000;

/** Een ander programma (meestal de Nanoleaf-app) stuurt nu beelden naar de strip. */
export class BusyError extends Error {
  constructor() { super('Een ander programma stuurt de strip aan'); }
}

/** Gedeeld gedrag: opdrachten na elkaar, en snel draaien samenvoegen tot de laatste stand. */
export class Strip {
  online = false;
  power = null;
  brightness = null;
  hold = null;
  #tail = Promise.resolve();
  #wanted = null;
  #flushing = null;

  constructor(id, path) {
    this.id = id;
    this.path = path;
  }

  queue(job) {
    const next = this.#tail.then(job);
    this.#tail = next.catch(() => {});
    return next;
  }

  async refresh() {
    const { power, brightness } = await this.queue(() => this.read());
    this.power = power;
    if (this.#wanted === null && brightness !== undefined) this.brightness = brightness;
    this.brightness ??= 100;
  }

  async setPower(on) {
    await this.queue(() => this.writePower(on));
    this.power = on;
  }

  /** Snel draaien geeft veel stapjes; alleen de laatste stand gaat naar de strip. */
  setBrightness(pct) {
    this.brightness = this.#wanted = Math.max(1, Math.min(100, Math.round(pct)));
    this.#flushing ??= (async () => {
      try {
        while (this.#wanted !== null) {
          await this.queue(async () => {
            const value = this.#wanted;
            await this.writeBrightness(value);
            if (this.#wanted === value) this.#wanted = null;
          });
        }
      } finally {
        this.#wanted = null;
        this.#flushing = null;
      }
    })();
    return this.#flushing;
  }
}

/** Rechtstreeks via USB. De verbinding staat alleen tijdens een opdracht open. */
export class UsbStrip extends Strip {
  zones = 75;
  #quietAt = 0;

  constructor(hid, id, path) {
    super(id, path);
    this.hid = hid;
  }

  async #open(job, listen = Date.now() - this.#quietAt > FRESH_MS) {
    let dev;
    try {
      dev = await this.hid.open(this.path);
      if (listen) await this.#listen(dev);
      return await job((type, data) => this.#ask(dev, type, data));
    } finally {
      await dev?.close().catch(() => {});
    }
  }

  // De Nanoleaf-app stuurt zo'n 21 beelden per seconde. De strip bevestigt elk beeld en Windows geeft
  // die bevestiging aan elk open programma. Zelf iets sturen zou dan een beeld verminken, dus eerst luisteren.
  async #listen(dev) {
    const end = Date.now() + LISTEN_MS;
    for (let left = LISTEN_MS; left > 0; left = end - Date.now()) {
      if (decode(await dev.read(left))?.type === (CMD.SET_COLORS | 0x80)) {
        this.#quietAt = 0;
        throw new BusyError();
      }
    }
    this.#quietAt = Date.now();
  }

  // Alle opdrachten zetten een absolute waarde, dus opnieuw sturen is veilig.
  async #ask(dev, type, data) {
    for (let i = 0; i < ATTEMPTS; i++) {
      for (const report of encode(type, data)) await dev.write(report);
      const end = Date.now() + REPLY_MS;
      for (let left = REPLY_MS; left > 0; left = end - Date.now()) {
        const reply = decode(await dev.read(left));
        if (reply?.type !== (type | 0x80)) continue;
        if (reply.status !== 0) throw new Error(`Strip weigert opdracht 0x${type.toString(16)}`);
        return reply.data;
      }
    }
    throw new Error('Strip geeft geen antwoord');
  }

  read() {
    return this.#open(async ask => {
      this.zones = (await ask(CMD.ZONES))[0] || 75;
      return { power: !!(await ask(CMD.GET_POWER))[0], brightness: toPct((await ask(CMD.GET_BRIGHTNESS))[0]) };
    }, true);
  }

  writePower(on) {
    return this.#open(async ask => {
      await ask(CMD.SET_POWER, [on ? 1 : 0]);
      if (!!(await ask(CMD.GET_POWER))[0] !== on) throw new Error('Strip nam aan/uit niet over');
    });
  }

  writeBrightness(pct) { return this.#open(ask => ask(CMD.SET_BRIGHTNESS, [toRaw(pct)])); }

  paint(rgb) { return this.queue(() => this.#open(ask => ask(CMD.SET_COLORS, solid(rgb, this.zones)))); }
}

/** Via de Nanoleaf Desktop-app, als die openstaat. */
export class AppStrip extends Strip {
  constructor(desktop, id) {
    super(id, id);
    this.desktop = desktop;
  }
  read() { return this.desktop.light(this.id); }
  writePower(power) { return this.desktop.setLight(this.id, { power }); }
  writeBrightness(brightness) { return this.desktop.setLight(this.id, { brightness }); }
  async paint() { throw new Error('Kleur werkt alleen als de Nanoleaf-app dicht is'); }
}

export const usbSource = hid => ({
  devices: async () => (await hid.devices(VID, PID)).filter(d => d.path && d.product !== 'NLUSB-BL'),
  create: (id, path) => new UsbStrip(hid, id, path),
});
export const appSource = desktop => ({
  devices: async () => (await desktop.lights()).map(id => ({ path: id })),
  create: id => new AppStrip(desktop, id),
});

/**
 * Houdt bij welke strip nummer 1 en welke nummer 2 is. De volgorde wordt bewaard,
 * zodat de nummers gelijk blijven als er een strip is losgekoppeld.
 */
export class Strips extends EventEmitter {
  #strips = new Map();
  #order;
  #save;
  #source;
  #scanning = null;
  busy = false;
  #holdTimer = null;

  constructor(source, { order = [], save = () => {} } = {}) {
    super();
    this.#source = source;
    this.#order = [...order];
    this.#save = save;
  }

  scan() {
    this.#scanning ??= this.#scan().finally(() => { this.#scanning = null; });
    return this.#scanning;
  }

  async #scan() {
    const found = await this.#source.devices();
    const serials = found.map(d => d.serialNumber);
    const paths = new Map(found.map(d => {
      const unique = d.serialNumber && serials.filter(s => s === d.serialNumber).length === 1;
      return [unique ? d.serialNumber : d.path, d.path];
    }));

    for (const [id, strip] of this.#strips) {
      if (!paths.has(id)) { strip.online = false; strip.hold = null; }
    }
    let busy = false;
    await Promise.all([...paths].map(async ([id, path]) => {
      const strip = this.#strips.get(id) ?? this.#source.create(id, path);
      strip.path = path;
      try {
        await strip.refresh();
        strip.online = true;
        this.#strips.set(id, strip);
      } catch (e) {
        busy ||= e instanceof BusyError;
        strip.online = false;
        strip.hold = null;
      }
    }));
    this.busy = busy;

    // Een onbekende strip krijgt eerst de plek van een verdwenen strip (andere USB-poort), anders een nieuw nummer.
    const before = this.#order.join('\n');
    for (const id of [...paths.keys()].sort()) {
      if (!this.#strips.has(id) || this.#order.includes(id)) continue;
      const gap = this.#order.findIndex(known => !paths.has(known));
      if (gap >= 0) this.#order[gap] = id; else this.#order.push(id);
    }
    if (this.#order.join('\n') !== before) this.#save(this.#order);
    this.emit('change');
  }

  /** target: "all" of het nummer van de strip ("1", "2"). */
  pick(target = 'all') {
    const all = this.#order.map(id => this.#strips.get(id));
    return (target === 'all' ? all : [all[Number(target) - 1]]).filter(s => s?.online);
  }

  list() {
    return this.#order.map((id, i) => ({ number: String(i + 1), online: !!this.#strips.get(id)?.online }));
  }

  state(target) {
    const strips = this.pick(target);
    if (!strips.length) return { online: false, busy: this.busy, on: false, brightness: null };
    const avg = strips.reduce((sum, s) => sum + s.brightness, 0) / strips.length;
    return { online: true, on: strips.some(s => s.power), brightness: Math.round(avg) };
  }

  async #each(target, job) {
    if (!this.pick(target).length) await this.scan();
    const strips = this.pick(target);
    if (!strips.length) throw this.busy ? new BusyError() : new Error('Geen strip gevonden');
    const results = await Promise.allSettled(strips.map(job));
    this.emit('change');
    const failed = results.find(r => r.status === 'rejected');
    if (failed) {
      void this.scan().catch(() => {});
      throw failed.reason;
    }
  }

  setPower(target, mode = 'toggle') {
    const on = mode === 'toggle' ? !this.state(target).on : mode === 'on';
    return this.#each(target, s => s.setPower(on));
  }

  setBrightness(target, pct) { return this.#each(target, s => s.setBrightness(pct)); }

  changeBrightness(target, delta) {
    const job = this.#each(target, s => s.setBrightness(s.brightness + delta));
    this.emit('change');
    return job;
  }

  /** Kleur aanzetten en vasthouden; zonder herhaling valt de strip terug op zijn eigen scènes. */
  async setColor(target, hex) {
    await this.#each(target, async s => {
      if (!s.power) await s.setPower(true);
      await s.paint(parseHex(hex));
      s.hold = hex;
    });
    this.#holdTimer ??= setInterval(() => this.#repaint(), HOLD_MS);
  }

  releaseColor(target) {
    for (const s of this.pick(target)) s.hold = null;
    this.emit('change');
  }

  holds(target, hex) {
    const strips = this.pick(target);
    return strips.length > 0 && strips.every(s => s.hold === hex);
  }

  #repaint() {
    const held = [...this.#strips.values()].filter(s => s.online && s.hold);
    if (!held.length) {
      clearInterval(this.#holdTimer);
      this.#holdTimer = null;
      return;
    }
    for (const s of held) if (s.power) s.paint(parseHex(s.hold)).catch(() => {});
  }

  async identify(number) {
    await this.#each(number, async s => {
      const was = s.power;
      for (let i = 0; i < 3; i++) {
        await s.setPower(!was); await wait(250);
        await s.setPower(was); await wait(250);
      }
    });
  }

  swap() {
    if (this.#order.length < 2) return;
    [this.#order[0], this.#order[1]] = [this.#order[1], this.#order[0]];
    this.#save(this.#order);
    this.emit('change');
  }
}
