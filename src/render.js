const ON = '#5fd38d';
const OFF = '#6b7280';
const svg = body => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="#15171c"/>${body}</svg>`)}`;
const text = (value, y, size, fill = '#fff') => `<text x="72" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="${size}" fill="${fill}" text-anchor="middle">${value}</text>`;

const missing = busy => (busy ? 'Sluit app' : 'Niet gevonden');
export const label = target => (target === 'all' ? 'Beide' : `Strip ${target}`);

export function powerKey(target, { online, busy, on }) {
  const c = on ? ON : OFF;
  return svg(`<g fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round"><path d="M72 24v26"/><path d="M53 33a30 30 0 1 0 38 0"/></g>`
    + text(online ? (on ? 'Aan' : 'Uit') : missing(busy), 109, online ? 20 : 17, online ? '#fff' : '#f2a65a') + text(label(target), 131, 16, '#9ca3af'));
}

export function brightnessKey(target, { online, busy, brightness }, action) {
  const pct = online ? brightness : 0;
  return svg(text(action, 52, 34) + `<rect x="22" y="70" width="100" height="10" rx="5" fill="#2b2f38"/><rect x="22" y="70" width="${pct}" height="10" rx="5" fill="#ffd166"/>`
    + text(online ? `${brightness}%` : missing(busy), 108, online ? 20 : 17, online ? '#fff' : '#f2a65a') + text(label(target), 131, 16, '#9ca3af'));
}

export function colorKey(target, hex, active) {
  return svg(`<circle cx="72" cy="56" r="32" fill="${hex}"/>${active ? '<circle cx="72" cy="56" r="40" fill="none" stroke="#fff" stroke-width="4"/>' : ''}`
    + text(label(target), 131, 16, '#9ca3af'));
}

export function mirrorKey(running) {
  const c = running ? ON : OFF;
  return svg(`<rect x="34" y="28" width="76" height="48" rx="5" fill="none" stroke="${c}" stroke-width="7"/><path d="M56 90h32" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`
    + text(running === null ? 'App uit?' : running ? 'Spiegelt' : 'Uit', 118, 20));
}

/** Schermpje boven de draaiknop: een blokje per strip, opgelicht als de knop die strip bedient. */
export function dial(target, { online, busy, on, brightness }, list) {
  const strips = list.length > 1 ? list : ['1', '2'].map(number => ({ number, online: list.some(s => s.number === number && s.online) }));
  const gap = 8;
  const w = (184 - gap * (strips.length - 1)) / strips.length;
  const font = 'font-family="Segoe UI, Arial, sans-serif" font-weight="600"';
  const blocks = strips.map((s, i) => {
    const x = 8 + i * (w + gap);
    const active = target === 'all' || target === s.number;
    const color = !s.online ? '#f2a65a' : '#ffd166';
    return `<rect x="${x + 1}" y="7" width="${w - 2}" height="34" rx="7" ${active ? `fill="${color}"` : 'fill="none" stroke="#4b5563" stroke-width="2"'}/>`
      + `<text x="${x + w / 2}" y="31" ${font} font-size="20" fill="${active ? '#15171c' : '#6b7280'}" text-anchor="middle">${s.number}</text>`;
  }).join('');
  const value = !online ? missing(busy) : on ? `${brightness}%` : 'Uit';
  const bar = online && on ? Math.round(1.84 * brightness) : 0;
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#000"/>${blocks}`
    + `<text x="8" y="73" ${font} font-size="17" fill="#d1d5db">${label(target)}</text>`
    + `<text x="192" y="74" ${font} font-size="${online ? 24 : 15}" fill="${online ? '#fff' : '#f2a65a'}" text-anchor="end">${value}</text>`
    + `<rect x="8" y="84" width="184" height="8" rx="4" fill="#2b2f38"/><rect x="8" y="84" width="${bar}" height="8" rx="4" fill="#ffd166"/></svg>`;
  return { canvas: `data:image/svg+xml;base64,${Buffer.from(image).toString('base64')}` };
}
