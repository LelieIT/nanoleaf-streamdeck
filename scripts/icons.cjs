// Tekent de pictogrammen van de plugin.
const fs = require('fs');
const { chromium } = require('playwright');
const out = 'com.nanoleafusb.strips.sdPlugin/imgs/';
const s = 'fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const shapes = {
  power: `<g ${s}><path d="M12 3v8"/><path d="M7 6a8 8 0 1 0 10 0"/></g>`,
  brightness: `<g ${s}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></g>`,
  color: `<path ${s} d="M12 3c4 5 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2-6 6-11z"/>`,
  mirror: `<g ${s}><rect x="3" y="4" width="18" height="12" rx="1.500"/><path d="M9 20h6"/></g>`,
  dial: `<g ${s}><circle cx="12" cy="12" r="8"/><path d="M12 4v5"/></g>`,
};
shapes.scene = `<path ${s} d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/>`;
shapes.category = shapes.mirror;
const wrap = (size, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">${body}</svg>`;
for (const [name, body] of Object.entries(shapes)) {
  fs.writeFileSync(`${out}${name}.svg`, wrap(name === 'category' ? 28 : 20, body));
  if (name !== 'category') fs.writeFileSync(`${out}${name}-key.svg`, wrap(144, `<rect width="24" height="24" fill="#15171c"/><g transform="translate(6 6) scale(.5)">${body}</g>`));
}
(async () => {
  const b = await chromium.launch();
  for (const [size, suffix] of [[256, ''], [512, '@2x']]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>*{margin:0}svg{display:block}</style>` + wrap(size, `<rect width="24" height="24" rx="4" fill="#15171c"/><rect x="4.500" y="6" width="15" height="10" rx="1" fill="none" stroke="#ffd166" stroke-width="1.500"/><path d="M9 19h6" stroke="#5fd38d" stroke-width="1.500" stroke-linecap="round"/>`));
    await p.screenshot({ path: `${out}plugin${suffix}.png`, omitBackground: true });
  }
  await b.close();
})();
