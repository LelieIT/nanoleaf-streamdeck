// Start de echte plugin tegen een nagebootste Stream Deck en Nanoleaf Desktop.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { makeLines } from './fake-lines.js';
const ID = 'com.nanoleafusb.strips';

async function start(name, { env = {}, appOpen }) {
  const dir = `test/out/${name}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync('test/out/bin', `${dir}/bin`, { recursive: true });
  fs.copyFileSync(`${ID}.sdPlugin/manifest.json`, `${dir}/manifest.json`);
  const hidLog = `${dir}/hid.log`; fs.rmSync(hidLog, { force: true });
  let running = false; const app = { open: appOpen, lights: { l1: { power: true, brightness: 40 }, l2: { power: true, brightness: 40 } } }; const calls = [];
  const mcp = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    if (!app.open) return req.socket.destroy();
    const m = JSON.parse(body);
    if (m.id === undefined) return res.writeHead(202).end();
    if (m.method === 'tools/call') {
      calls.push(m.params);
      if (m.params.name.startsWith('start')) running = true;
      if (m.params.name.startsWith('stop')) running = false;
    }
    const { name: tool, arguments: args } = m.params ?? {};
    let out = { isRunning: running, mode: '4D' };
    if (tool === 'list_devices') out = { results: Object.keys(app.lights).map(id => ({ id, model: 'NL82K2' })) };
    if (tool === 'get_light_state') out = { results: args.devices.map(({ device }) => ({ device, ok: true, data: { fixtures: [{ id: 0, ...app.lights[device] }] } })) };
    if (tool === 'set_light_state') out = { results: args.states.map(({ device, ...c }) => { Object.assign(app.lights[device], c); return { device, ok: true }; }) };
    const result = m.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { tools: {} } }
      : { content: [{ type: 'text', text: JSON.stringify(out) }] };
    res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'x' });
    res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n\n`); // stroom blijft open
  }).listen(0);
  const wss = new WebSocketServer({ port: 0 });
  await new Promise(r => setTimeout(r, 50));
  const info = { application: { font: '', language: 'en', platform: 'windows', platformVersion: '11', version: '7.1.0' }, plugin: { uuid: ID, version: '1.0.0.0' }, devicePixelRatio: 1, colors: {}, devices: [{ id: 'd', name: 'Plus', size: { columns: 4, rows: 2 }, type: 7 }] };
  const child = spawn(process.execPath, ['bin/plugin.mjs', '-port', wss.address().port, '-pluginUUID', ID, '-registerEvent', 'registerPlugin', '-info', JSON.stringify(info)], {
    cwd: dir, stdio: 'inherit', env: { ...process.env, ...env, FAKE_LOG: 'hid.log', NANOLEAF_MCP_URL: `http://127.0.0.1:${mcp.address().port}/mcp` } });
  const got = [];
  const ws = await new Promise((r, no) => {
    wss.on('connection', r);
    child.on('exit', c => { wss.close(); mcp.close(); no(new Error(`plugin gestopt (${c}), zie test/out/logs`)); });
  });
  ws.on('message', raw => {
    const m = JSON.parse(raw); got.push(m);
    if (m.event === 'getGlobalSettings') ws.send(JSON.stringify({ event: 'didReceiveGlobalSettings', id: m.id, payload: { settings: {} } }));
  });
  const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const ev = (event, kind, settings = {}, extra = {}, controller = 'Keypad') => ws.send(JSON.stringify({ event, action: `${ID}.${kind}`, context: kind, device: 'd', payload: { controller, settings, coordinates: { column: 0, row: 0 }, isInMultiAction: false, ...extra } }));
  ev.raw = m => ws.send(JSON.stringify(m));
  const wire = () => (fs.existsSync(hidLog) ? fs.readFileSync(hidLog, 'utf8').trim().split('\n').map(JSON.parse) : []);
  const stop = () => { child.removeAllListeners('exit'); child.kill(); wss.clients.forEach(c => c.terminate()); wss.close(); mcp.closeAllConnections(); mcp.close(); };
  await until(() => got.some(m => m.event === 'registerPlugin'), 'aanmelden');
  for (const k of ['power', 'brightness', 'color', 'mirror']) ev('willAppear', k);
  ev('willAppear', 'dial', {}, {}, 'Encoder');
  const feedback = v => until(() => got.some(m => m.event === 'setFeedback' && Buffer.from(m.payload.canvas.split(',')[1], 'base64').toString().includes(`>${v}<`)), `draaiknop ${v}`);
  const alerts = () => got.filter(m => m.event === 'showAlert').length;
  return { app, calls, got, ev, wire, until, feedback, alerts, stop };
}

test('app dicht: via USB', { timeout: 20000 }, async () => {
  const { ev, wire, until, feedback, alerts, got, stop } = await start('usb', { appOpen: false });
  try {
    await feedback('50%');
    ev('keyDown', 'power', { target: '2', mode: 'off' });
    await until(() => wire().some(l => l[0] === 'usb-b' && l[1] === 7 && l[2] === 0), 'strip 2 uit');
    assert.ok(!wire().some(l => l[0] === 'usb-a' && l[1] === 7));
    ev('dialRotate', 'dial', { target: '1' }, { ticks: 5, pressed: false }, 'Encoder');
    await until(() => wire().some(l => l[0] === 'usb-a' && l[1] === 9 && l[2] === 153), 'draaien');
    ev('touchTap', 'dial', {}, { hold: false, tapPos: [1, 1] }, 'Encoder');
    await until(() => got.some(m => m.event === 'setSettings' && m.payload.target === '1'), 'tik');
    await feedback('Strip 1');
    ev('keyDown', 'color', { target: '1', color: '#112233' });
    await until(() => wire().some(l => l[0] === 'usb-a' && l[1] === 2 && l[2] === 0x22 && l[3] === 0x11), 'kleur');
    assert.equal(alerts(), 0);
  } finally { stop(); }
});

test('app open: via de app en niets via USB', { timeout: 20000 }, async () => {
  const { app, calls, ev, wire, until, feedback, alerts, stop } = await start('app', { appOpen: true, env: { FAKE_BUSY: '1' } });
  try {
    await feedback('40%');
    ev('keyDown', 'power', { target: '2', mode: 'toggle' });
    await until(() => !app.lights.l2.power, 'strip 2 uit');
    assert.equal(app.lights.l1.power, true);
    ev('dialRotate', 'dial', { target: '1' }, { ticks: 5, pressed: false }, 'Encoder');
    await until(() => app.lights.l1.brightness === 50, 'draaien');
    ev('keyDown', 'mirror');
    await until(() => calls.some(c => c.name === 'start_screen_mirror' && c.arguments.mode === '4D'), 'spiegelen');
    assert.equal(alerts(), 0);
    ev('keyDown', 'color', { target: '1', color: '#112233' });
    await until(() => alerts() === 1, 'kleur geweigerd');
    assert.deepEqual(wire(), []);
  } finally { stop(); }
});

test('app open zonder MCP: melden en van strip afblijven', { timeout: 20000 }, async () => {
  const { ev, wire, until, feedback, alerts, stop } = await start('busy', { appOpen: false, env: { FAKE_BUSY: '1' } });
  try {
    await feedback('Sluit app');
    ev('keyDown', 'power');
    await until(() => alerts() === 1, 'waarschuwing');
    assert.deepEqual(wire(), []);
  } finally { stop(); }
});

test('Lines: koppelen, bedienen en de strips met rust laten', { timeout: 20000 }, async () => {
  const lamp = await makeLines(); lamp.pairing = true;
  const { ev, got, wire, until, feedback, alerts, stop } = await start('lines', { appOpen: false, env: { NANOLEAF_LINES_PORT: String(lamp.port) } });
  try {
    for (const k of ['lines-power', 'lines-brightness', 'lines-color', 'lines-scene']) ev('willAppear', k);
    ev('willAppear', 'lines-dial', {}, {}, 'Encoder');
    await feedback('Koppel eerst');
    ev('propertyInspectorDidAppear', 'lines-power');
    await until(() => got.some(m => m.event === 'sendToPropertyInspector' && m.payload.lines), 'lijst voor instellingen');
    ev.raw({ event: 'sendToPlugin', action: `${ID}.lines-power`, context: 'lines-power', payload: { pair: true, host: '127.0.0.1' } });
    await until(() => got.some(m => m.event === 'setGlobalSettings' && m.payload.lines?.token), 'sleutel bewaard');
    await feedback('60%');
    assert.ok(!got.some(m => m.event === 'sendToPropertyInspector' && JSON.stringify(m).includes('geheim')));
    ev('dialRotate', 'lines-dial', {}, { ticks: 5, pressed: false }, 'Encoder');
    await until(() => lamp.brightness === 70, 'draaien');
    ev('touchTap', 'lines-dial', {}, { hold: false, tapPos: [1, 1] }, 'Encoder');
    await until(() => lamp.select === 'Vuur & as', 'volgende scene');
    await feedback('Vuur &#38; as');
    ev('keyDown', 'lines-color', { color: '#00ff00' });
    await until(() => lamp.hue === 120, 'kleur');
    ev('keyDown', 'lines-power', { mode: 'off' });
    await until(() => lamp.on === false, 'uit');
    assert.equal(alerts(), 0);
    assert.ok(!wire().some(l => [2, 7, 9].includes(l[1])));
  } finally { stop(); lamp.close(); }
});
