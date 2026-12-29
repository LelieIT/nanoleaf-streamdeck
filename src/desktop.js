// Schermspiegeling zit in de Nanoleaf Desktop-app. Die luistert lokaal op deze pc (MCP).
const URL_ = 'http://127.0.0.1:15765/mcp';
const VERSION = '2025-03-26';

export class Desktop {
  #session = null;
  #nextId = 1;
  #url;
  constructor(url = URL_) { this.#url = url; }

  async #post(method, params, notify = false) {
    const id = this.#nextId++;
    const abort = AbortSignal.timeout(6000);
    let res;
    try {
      res = await fetch(this.#url, {
        method: 'POST',
        signal: abort,
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(this.#session && { 'MCP-Protocol-Version': this.#session.version }),
          ...(this.#session?.id && { 'Mcp-Session-Id': this.#session.id }),
        },
        body: JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id }), method, params }),
      });
    } catch {
      this.#session = null;
      throw new Error('Nanoleaf Desktop is niet bereikbaar');
    }
    if (!res.ok) {
      this.#session = null;
      await res.body?.cancel();
      const error = new Error(`Nanoleaf Desktop gaf fout ${res.status}`);
      error.status = res.status;
      throw error;
    }
    if (notify) { await res.body?.cancel(); return {}; }
    const msg = await readReply(res, id);
    if (msg.error) throw new Error('Nanoleaf Desktop weigert de opdracht');
    return { result: msg.result, session: res.headers.get('mcp-session-id') };
  }

  async #call(name, args = {}, retry = true) {
    if (!this.#session) {
      const { result, session } = await this.#post('initialize', {
        protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'nanoleaf-usb-strips', version: '1.1.0' },
      });
      this.#session = { id: session, version: result.protocolVersion ?? VERSION };
      await this.#post('notifications/initialized', undefined, true);
    }
    let result;
    try {
      ({ result } = await this.#post('tools/call', { name, arguments: args }));
    } catch (error) {
      if (error.status === 404 && retry) return this.#call(name, args, false); // sessie verlopen
      throw error;
    }
    if (result?.isError) throw new Error('Nanoleaf Desktop kon de opdracht niet uitvoeren');
    if (result?.structuredContent) return result.structuredContent;
    const text = result?.content?.find(c => c.type === 'text')?.text;
    try { return JSON.parse(text); } catch { return {}; }
  }

  /** De strips die de app kent. */
  async lights() {
    const { results = [] } = await this.#call('list_devices');
    return results.filter(d => (d.model ?? d.modelNumber) === 'NL82K2').map(d => d.id ?? d.device ?? d.serialNumber ?? d.serial).filter(Boolean);
  }

  async light(device) {
    const row = own(await this.#call('get_light_state', { devices: [{ device }] }), device);
    const state = row.data?.fixtures?.find(f => f.id === 0);
    if (typeof state?.power !== 'boolean') throw new Error('Nanoleaf Desktop gaf geen stand door');
    return { power: state.power, brightness: Number.isFinite(state.brightness) ? Math.round(state.brightness) : undefined };
  }

  async setLight(device, change) {
    own(await this.#call('set_light_state', { states: [{ device, ...change }] }), device);
  }

  status() { return this.#call('get_screen_mirror_status'); }
  start(mode) { return this.#call('start_screen_mirror', { mode }); }
  stop() { return this.#call('stop_screen_mirror'); }
}

function own({ results = [] }, device) {
  const row = results.find(r => r.device === device);
  if (!row?.ok) throw new Error('Nanoleaf Desktop kon de strip niet bedienen');
  return row;
}

async function readReply(res, id) {
  if (!res.headers.get('content-type')?.includes('text/event-stream')) return res.json();
  // De app kan de stroom openhouden, dus stoppen zodra het juiste antwoord binnen is.
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const data = buffer.slice(0, end).split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n');
      buffer = buffer.slice(end + 2);
      if (!data) continue;
      const msg = JSON.parse(data);
      if (msg.id === id) return msg;
    }
  }
  throw new Error('Nanoleaf Desktop gaf geen antwoord');
}
