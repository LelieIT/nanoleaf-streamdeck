// Twee nagebootste strips die zich aan het echte protocol houden.
import fs from 'node:fs';
export function makeStrip(path, serialNumber = '') {
  return { path, serialNumber, power: 1, brightness: 128, colors: null, log: [], ignore: 0, noise: false, plugged: true, streaming: false, opens: 0, maxOpens: 0 };
}
export function makeHid(strips) {
  return {
    devices: async () => strips.filter(s => s.plugged).map(({ path, serialNumber }) => ({ path, serialNumber, product: 'PC Screen Mirror LS' })),
    open: async path => {
      const s = strips.find(x => x.path === path && x.plugged);
      if (!s) throw new Error('weg');
      s.maxOpens = Math.max(s.maxOpens, ++s.opens);
      const replies = [];
      let buf = [];
      const reply = (type, ...data) => replies.push(Buffer.concat([Buffer.from([type | 0x80, 0, data.length, ...data]), Buffer.alloc(61 - data.length)]));
      return {
        async write(r) {
          if (r.length !== 65 || r[0] !== 0) throw new Error('verkeerd rapport');
          buf.push(...r.slice(1));
          const len = (buf[1] << 8) | buf[2];
          if (buf.length < len + 3) return;
          const type = buf[0], data = buf.slice(3, 3 + len);
          buf = [];
          s.log.push([type, ...data.slice(0, 3)]);
          if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify([path, type, ...data.slice(0, 3)]) + '\n');
          if (s.ignore-- > 0) return;
          if (s.noise) { replies.push(Buffer.from([0x85, 0, 4, 1, 1, 2, 0])); reply(2, 0); }
          if (type === 2) { if (data.length !== 225) return reply(2, 1); s.colors = data; reply(2, 0); }
          if (type === 3) reply(3, 0, 75);
          if (type === 6) reply(6, 0, s.power);
          if (type === 7) { s.power = data[0]; reply(7, 0); }
          if (type === 8) reply(8, 0, s.brightness);
          if (type === 9) { s.brightness = data[0]; reply(9, 0); }
        },
        async read(ms) {
          if (s.streaming || process.env.FAKE_BUSY) { await new Promise(r => setTimeout(r, 46)); reply(2, 0); }
          if (!replies.length) await new Promise(r => setTimeout(r, ms));
          return replies.shift();
        },
        async close() { s.opens--; },
      };
    },
  };
}
export default makeHid([makeStrip('usb-a'), makeStrip('usb-b')]);
