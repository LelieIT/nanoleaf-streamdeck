// Nagebootste Lines met de lokale API van Nanoleaf.
import http from 'node:http';
export async function makeLines() {
  const l = { on: true, brightness: 60, hue: 0, sat: 0, colorMode: 'effect', select: 'Zee', scenes: ['Zee', 'Vuur & as', 'Bos'], pairing: false, token: 'geheim', log: [] };
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const end = (code, data) => res.writeHead(code).end(data && JSON.stringify(data));
    if (req.method === 'POST' && req.url === '/api/v1/new') return l.pairing ? end(200, { auth_token: l.token }) : end(403);
    const [, , , token, path] = req.url.split('/');
    if (token !== l.token) return end(401);
    if (req.method === 'GET') return end(200, { name: 'Lines 1', model: 'NL59', effects: { select: l.select, effectsList: l.scenes },
      state: { on: { value: l.on }, brightness: { value: l.brightness }, hue: { value: l.hue }, sat: { value: l.sat }, colorMode: l.colorMode } });
    const data = JSON.parse(body); l.log.push(data);
    if (path === 'effects') { if (!l.scenes.includes(data.select)) return end(404); l.select = data.select; l.colorMode = 'effect'; }
    if (path === 'state') { for (const [k, v] of Object.entries(data)) l[k] = v.value; if (data.hue) l.colorMode = 'hs'; }
    end(204);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return Object.assign(l, { port: server.address().port, close: () => { server.closeAllConnections(); server.close(); } });
}
