import dgram from 'node:dgram';
import os from 'node:os';
import { Strip } from './strips.js';
import { parseHex } from './protocol.js';

const PORT = 16021;
const TIMEOUT_MS = 3000;
const SEARCH_EVERY_MS = 30000;
const SERVICE = '_nanoleafapi';
export const isIPv4 = s => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split('.').every(n => Number(n) < 256);

/** Zoekt Nanoleaf-lampen op het netwerk (mDNS). De afzender van een antwoord is de lamp zelf. */
export function discover({ group = '224.0.0.251', port = 5353, ms = 2000, addresses } = {}) {
  const name = Buffer.concat([...[SERVICE, '_tcp', 'local'].map(l => Buffer.from([l.length, ...Buffer.from(l)])), Buffer.from([0])]);
  // Eén PTR-vraag, met het verzoek om rechtstreeks te antwoorden.
  const query = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), name, Buffer.from([0, 12, 0x80, 1])]);
  addresses ??= Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);
  const found = new Set();
  return Promise.all(addresses.map(address => new Promise(done => {
    const socket = dgram.createSocket('udp4');
    const stop = () => { clearTimeout(timer); try { socket.close(); } catch { /* al dicht */ } done(); };
    const timer = setTimeout(stop, ms);
    socket.on('error', stop);
    socket.on('message', (msg, from) => { if ((msg[2] & 0x80) && msg.includes(SERVICE)) found.add(from.address); });
    socket.bind(0, address, () => {
      try { socket.setMulticastInterface(address); } catch { /* standaardroute gebruiken */ }
      socket.send(query, port, group, () => {});
    });
  }))).then(() => [...found]);
}

/** #rrggbb naar tint (0-360) en verzadiging (0-100). De helderheid blijft zoals hij is. */
export function toHueSat(hex) {
  const [r, g, b] = parseHex(hex).map(v => v / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: Math.round(h * 60) % 360, sat: max ? Math.round((d / max) * 100) : 0 };
}

/** Nanoleaf Lines via wifi, met de lokale API van de lamp. */
export class Lines extends Strip {
  name = '';
  scenes = [];
  scene = null;
  color = null;
  #host;
  #token;
  #save;
  #port;
  #find;
  #searchedAt = 0;
  #rejected = false;

  constructor({ host, token } = {}, { save = () => {}, port = PORT, find = discover } = {}) {
    super('lines');
    this.#host = host;
    this.#token = token;
    this.#save = save;
    this.#port = port;
    this.#find = find;
  }

  get paired() { return !!this.#token && !this.#rejected; }

  async #http(host, path, method = 'GET', body) {
    let res;
    try {
      res = await fetch(`http://${host}:${this.#port}/api/v1/${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), ...(body && { body: JSON.stringify(body) }),
      });
    } catch {
      throw new Error('Lines niet bereikbaar'); // zonder adres of sleutel in het logboek
    }
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`Lines gaf fout ${res.status}`), { status: res.status });
    return text ? JSON.parse(text) : {};
  }

  #api(path, method, body) {
    if (!this.paired) throw new Error('Lines zijn nog niet gekoppeld');
    return this.#http(this.#host, `${this.#token}/${path}`, method, body);
  }

  async refresh() {
    try {
      await super.refresh();
      this.online = true;
    } catch (e) {
      this.online = false;
      if (e.status === 401 || e.status === 403) this.#rejected = true;
      throw e;
    }
  }

  async read() {
    let info;
    try {
      info = await this.#api('');
    } catch (e) {
      if (e.status || !this.paired || Date.now() - this.#searchedAt < SEARCH_EVERY_MS) throw e;
      info = await this.#search(e);
    }
    this.name = info.name ?? '';
    this.scenes = info.effects?.effectsList ?? [];
    const { on, brightness, colorMode } = info.state;
    this.scene = colorMode === 'effect' ? info.effects?.select ?? null : null;
    if (colorMode !== 'hs') this.color = null;
    return { power: on.value, brightness: brightness.value };
  }

  // De router kan een ander adres hebben uitgedeeld. De sleutel past maar op één lamp.
  async #search(error) {
    this.#searchedAt = Date.now();
    for (const host of await this.#find()) {
      try {
        const info = await this.#http(host, `${this.#token}/`);
        this.#remember(host, this.#token);
        return info;
      } catch { /* andere lamp */ }
    }
    throw error;
  }

  #remember(host, token) {
    this.#host = host;
    this.#token = token;
    this.#rejected = false;
    this.#save({ host, token });
  }

  /** Vraagt een sleutel aan. Dat lukt alleen kort nadat de lamp in de koppelstand is gezet. */
  async pair(host) {
    if (host && !isIPv4(host)) throw new Error('Dat is geen geldig IP-adres.');
    const hosts = host ? [host] : await this.#find();
    if (!hosts.length) throw new Error('Geen Nanoleaf-lamp gevonden. Vul het IP-adres in; dat staat in de Nanoleaf-app of je router.');
    let reached = false;
    for (const h of hosts) {
      try {
        const { auth_token: token } = await this.#http(h, 'new', 'POST');
        if (!token) continue;
        this.#remember(h, token);
        await this.refresh();
        return;
      } catch (e) { reached ||= !!e.status; }
    }
    throw new Error(reached ? 'Lamp gevonden, maar niet in de koppelstand. Houd de aan/uit-knop 5 tot 7 seconden vast tot het lampje knippert en probeer het binnen 30 seconden opnieuw.'
      : 'De lamp geeft geen antwoord. Controleer het IP-adres en of je pc op hetzelfde netwerk zit.');
  }

  writePower(on) { return this.#api('state', 'PUT', { on: { value: on } }); }
  writeBrightness(value) { return this.#api('state', 'PUT', { brightness: { value } }); }

  async #ready() { if (!this.online) await this.refresh(); }

  async switchPower(mode = 'toggle') {
    await this.#ready();
    await this.setPower(mode === 'toggle' ? !this.power : mode === 'on');
  }

  async changeBrightness(delta) {
    await this.#ready();
    await this.setBrightness(this.brightness + delta);
  }

  async setColor(hex) {
    const { hue, sat } = toHueSat(hex);
    await this.queue(() => this.#api('state', 'PUT', { on: { value: true }, hue: { value: hue }, sat: { value: sat } }));
    this.power = true;
    this.color = hex;
    this.scene = null;
  }

  /** Zonder naam: de volgende scène uit de lijst. */
  async setScene(name) {
    await this.#ready();
    const next = name || this.scenes[(this.scenes.indexOf(this.scene) + 1) % this.scenes.length];
    if (!next) throw new Error('Geen scènes gevonden op de Lines');
    await this.queue(() => this.#api('effects', 'PUT', { select: next }));
    if (!this.power) await this.setPower(true);
    this.scene = next;
    this.color = null;
  }

  state() {
    return {
      online: this.online, on: !!this.power, brightness: this.brightness,
      problem: this.paired ? 'Niet bereikbaar' : 'Koppel eerst',
    };
  }
}
