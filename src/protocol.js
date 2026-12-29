// USB-protocol van de Nanoleaf PC Screen Mirror Lightstrip (NL82K2).
// Bericht: [type][lengte, 2 bytes big-endian][data], in HID-rapporten van 64 bytes.
// Antwoord: type | 0x80, eerste databyte is de status (0 = goed).
export const VID = 0x37fa;
export const PID = 0x8202;
export const REPORT = 64;
export const CMD = { SET_COLORS: 0x02, ZONES: 0x03, GET_POWER: 0x06, SET_POWER: 0x07, GET_BRIGHTNESS: 0x08, SET_BRIGHTNESS: 0x09 };

export function encode(type, data = []) {
  const msg = [type, data.length >> 8, data.length & 0xff, ...data];
  const out = [];
  for (let i = 0; i < msg.length; i += REPORT) {
    const report = Buffer.alloc(REPORT + 1); // byte 0 is het rapportnummer (0)
    Buffer.from(msg.slice(i, i + REPORT)).copy(report, 1);
    out.push(report);
  }
  return out;
}

export function decode(raw) {
  if (!raw || raw.length < 4) return null;
  const length = (raw[1] << 8) | raw[2];
  return { type: raw[0], status: raw[3], data: [...raw.slice(4, 3 + length)] };
}

export const toRaw = pct => Math.round(Math.max(0, Math.min(100, pct)) * 2.55);
export const toPct = raw => Math.round(raw / 2.55);

export function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [n >> 16, (n >> 8) & 255, n & 255];
}

// De strip verwacht groen, rood, blauw.
export const solid = ([r, g, b], zones) => Array.from({ length: zones }, () => [g, r, b]).flat();
