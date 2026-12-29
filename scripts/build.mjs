import { build } from 'esbuild';
import fs from 'node:fs';
const P = 'com.nanoleafusb.strips.sdPlugin';
fs.rmSync(`${P}/bin`, { recursive: true, force: true });
const opts = {
  entryPoints: ['src/plugin.js'], bundle: true, platform: 'node', target: 'node24', format: 'esm',
  banner: { js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" },
};
await build({ ...opts, outfile: `${P}/bin/plugin.js`, external: ['node-hid'] });
fs.writeFileSync(`${P}/bin/package.json`, '{"type":"module"}\n');
// node-hid heeft een kant-en-klaar Windows-deel; alleen dat gaat mee.
const nm = `${P}/bin/node_modules`;
for (const f of ['nodehid.js', 'binding-options.js', 'report-descriptor.js', 'package.json', 'LICENSE-bsd.txt', 'prebuilds/HID-win32-x64', 'prebuilds/HID-win32-arm64']) {
  fs.cpSync(`node_modules/node-hid/${f}`, `${nm}/node-hid/${f}`, { recursive: true });
}
fs.cpSync('node_modules/pkg-prebuilds', `${nm}/pkg-prebuilds`, { recursive: true, filter: f => !/pkg-prebuilds\/(node_modules|bin)(\/|$)/.test(f) });
// Testversie met nagebootste strips.
await build({ ...opts, outfile: 'test/out/bin/plugin.mjs', plugins: [{
  name: 'fake', setup(b) { b.onResolve({ filter: /^\.\/hid\.js$/ }, () => ({ path: fs.realpathSync('test/fake-hid.js') })); },
}] });
