import test from 'node:test';
import assert from 'node:assert/strict';
import { BusyError, Strips, usbSource } from '../src/strips.js';
import { encode } from '../src/protocol.js';
import { makeHid, makeStrip } from './fake-hid.js';

async function setup(opts, a = makeStrip('a'), b = makeStrip('b')) {
  const saved = [];
  const strips = new Strips(usbSource(makeHid([a, b])), { save: o => saved.push([...o]), ...opts });
  await strips.scan();
  return { a, b, strips, saved };
}

test('kleurbericht past in vier rapporten', () => {
  const r = encode(2, Array(225).fill(9));
  assert.equal(r.length, 4);
  assert.deepEqual([...r[0].slice(0, 4)], [0, 2, 0, 225]);
});
test('strips apart en samen schakelen', async () => {
  const { a, b, strips } = await setup();
  await strips.setPower('2', 'off');
  assert.deepEqual([a.power, b.power], [1, 0]);
  await strips.setPower('all', 'toggle'); // een aan, een uit -> beide uit
  assert.deepEqual([a.power, b.power], [0, 0]);
  await strips.setPower('all', 'toggle');
  assert.deepEqual([a.power, b.power], [1, 1]);
});
test('snel draaien wordt samengevoegd en eindigt goed', async () => {
  const { a, strips } = await setup();
  const jobs = [];
  for (let i = 0; i < 20; i++) jobs.push(strips.changeBrightness('1', 2));
  await Promise.all(jobs);
  assert.equal(strips.state('1').brightness, 90);
  assert.equal(a.brightness, 229);
  assert.ok(a.log.filter(l => l[0] === 9).length < 6);
  assert.equal(a.maxOpens, 1);
  await strips.changeBrightness('1', -500);
  assert.equal(strips.state('1').brightness, 1);
});
test('gemist antwoord en vreemde berichten', async () => {
  const { a, strips } = await setup();
  a.ignore = 1; a.noise = true;
  await strips.setPower('1', 'off');
  assert.equal(a.power, 0);
});
test('kleur in GRB, blijft staan tot loslaten', async () => {
  const { a, b, strips } = await setup();
  a.power = 0; await strips.scan();
  await strips.setColor('1', '#ff8000');
  assert.deepEqual(a.colors.slice(0, 3), [128, 255, 0]);
  assert.equal(a.power, 1);
  assert.equal(b.colors, null);
  const count = () => a.log.filter(l => l[0] === 2).length;
  await new Promise(r => setTimeout(r, 1200));
  assert.ok(count() >= 2);
  strips.releaseColor('1');
  await new Promise(r => setTimeout(r, 1100));
  const n = count();
  await new Promise(r => setTimeout(r, 1100));
  assert.equal(count(), n);
});
test('nummers blijven gelijk bij loskoppelen en herstart', async () => {
  const { a, strips, saved } = await setup();
  assert.deepEqual(saved, [['a', 'b']]);
  a.plugged = false; await strips.scan();
  assert.equal(strips.state('1').online, false);
  assert.equal(strips.state('2').online, true);
  await assert.rejects(strips.setPower('1', 'on'));
  a.plugged = true; a.path = 'c'; await strips.scan(); // andere poort
  assert.equal(strips.state('1').online, true);
  assert.deepEqual(saved.at(-1), ['c', 'b']);
  strips.swap();
  assert.deepEqual(saved.at(-1), ['b', 'c']);
});
test('gelijke serienummers worden niet samengevoegd', async () => {
  const { strips } = await setup({}, makeStrip('a', 'X'), makeStrip('b', 'X'));
  assert.equal(strips.list().length, 2);
});
test('niets sturen zolang de app beelden stuurt', async () => {
  const { a, strips } = await setup();
  a.streaming = true;
  await strips.scan();
  const n = a.log.length;
  assert.deepEqual([strips.busy, strips.state('1').online], [true, false]);
  await assert.rejects(strips.setPower('1', 'off'), BusyError);
  assert.equal(a.log.length, n);
  a.streaming = false;
  await strips.setPower('1', 'off');
  assert.equal(a.power, 0);
});
