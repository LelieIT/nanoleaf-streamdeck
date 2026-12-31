import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { Lines, discover, toHueSat } from '../src/lines.js';
import { makeLines } from './fake-lines.js';

async function setup(t, config = { host: '127.0.0.1', token: 'geheim' }, hosts = ['127.0.0.1']) {
  const lamp = await makeLines(); t.after(lamp.close);
  const saved = [];
  return { lamp, saved, lines: new Lines(config, { port: lamp.port, save: x => saved.push(x), find: async () => hosts }) };
}
test('koppelen lukt alleen in de koppelstand', async t => {
  const { lamp, saved, lines } = await setup(t, {});
  await assert.rejects(lines.switchPower(), /niet gekoppeld/);
  await assert.rejects(lines.pair(), /koppelstand/);
  await assert.rejects(lines.pair('evil.example/x'), /geldig IP/);
  lamp.pairing = true;
  await lines.pair();
  assert.deepEqual(saved, [{ host: '127.0.0.1', token: 'geheim' }]);
  assert.deepEqual([lines.online, lines.name, lines.brightness], [true, 'Lines 1', 60]);
});
test('niets gevonden geeft duidelijke melding', async t => {
  const { lines } = await setup(t, {}, []);
  await assert.rejects(lines.pair(), /IP-adres/);
});
test('aan/uit, kleur en scènes', async t => {
  const { lamp, lines } = await setup(t);
  await lines.switchPower();
  assert.equal(lamp.on, false);
  await lines.switchPower('off');
  assert.equal(lamp.on, false);
  await lines.setScene('Bos');
  assert.deepEqual([lamp.select, lamp.on], ['Bos', true]);
  await lines.setScene(); // na de laatste weer de eerste
  assert.equal(lamp.select, 'Zee');
  await lines.setColor('#0000ff');
  assert.deepEqual([lamp.hue, lamp.sat, lamp.brightness], [240, 100, 60]);
  await lines.refresh();
  assert.equal(lines.color, '#0000ff');
});
test('snel draaien wordt samengevoegd', async t => {
  const { lamp, lines } = await setup(t);
  await lines.refresh();
  await Promise.all(Array.from({ length: 20 }, () => lines.changeBrightness(1)));
  assert.equal(lamp.brightness, 80);
  assert.ok(lamp.log.length < 6);
});
test('nieuw IP-adres wordt zelf gevonden', async t => {
  const { saved, lines } = await setup(t, { host: '127.0.0.9', token: 'geheim' });
  // 127.0.0.9 luistert niet: de nagebootste lamp zit alleen op 127.0.0.1
  await lines.refresh();
  assert.equal(lines.online, true);
  assert.equal(saved[0].host, '127.0.0.1');
});
test('ingetrokken sleutel vraagt om opnieuw koppelen', async t => {
  const { lines } = await setup(t, { host: '127.0.0.1', token: 'oud' });
  await assert.rejects(lines.refresh());
  assert.equal(lines.paired, false);
  assert.equal(lines.state().problem, 'Koppel eerst');
});
test('zoeken herkent alleen Nanoleaf-antwoorden', async t => {
  const server = dgram.createSocket('udp4'); t.after(() => server.close());
  await new Promise(r => server.bind(0, '127.0.0.1', r));
  let answer = true;
  server.on('message', (q, from) => { const a = Buffer.from(q); if (answer) a[2] = 0x84; server.send(a, from.port, from.address); });
  const opts = { group: '127.0.0.1', port: server.address().port, ms: 200, addresses: ['127.0.0.1'] };
  assert.deepEqual(await discover(opts), ['127.0.0.1']);
  answer = false; // een vraag van een ander apparaat telt niet
  assert.deepEqual(await discover(opts), []);
});
test('kleuromrekening', () => {
  assert.deepEqual(toHueSat('#ff0000'), { hue: 0, sat: 100 });
  assert.deepEqual(toHueSat('#ffffff'), { hue: 0, sat: 0 });
  assert.deepEqual(toHueSat('#ff8000'), { hue: 30, sat: 100 });
});
