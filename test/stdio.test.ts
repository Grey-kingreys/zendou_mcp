import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const BIN = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const KEY = 'zd_live_STDIOSECRETSECRET99';

interface Seen {
  method: string;
  url: string;
  auth: string | undefined;
  ua: string | undefined;
  body: string;
}

async function readBody(req: IncomingMessage): Promise<string> {
  let s = '';
  for await (const chunk of req) s += chunk;
  return s;
}

test('binaire compilé : initialisation, 9 outils, appel réel via HTTP local', async () => {
  const seen: Seen[] = [];
  const http = createServer(async (req, res) => {
    seen.push({
      method: req.method ?? '',
      url: req.url ?? '',
      auth: req.headers.authorization,
      ua: req.headers['user-agent'],
      body: await readBody(req),
    });
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/billing/balance') {
      res.end(JSON.stringify({ balance: 7, totalPurchased: 5, totalGifted: 5, totalConsumed: 3 }));
    } else if (req.url === '/v1/emails' && req.method === 'POST') {
      res.statusCode = 202;
      res.end(JSON.stringify({ id: 'em_stdio', status: 'queued' }));
    } else {
      res.statusCode = 403;
      res.end(JSON.stringify({ statusCode: 403, error: 'Forbidden', message: `Refus pour ${KEY}`, errors: [] }));
    }
  });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const port = (http.address() as AddressInfo).port;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    env: { PATH: process.env.PATH ?? '', ZENDOU_API_KEY: KEY, ZENDOU_API_URL: `http://127.0.0.1:${port}/` },
    stderr: 'pipe',
  });
  let stderr = '';
  const client = new Client({ name: 'stdio-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    transport.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));

    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      ['add_domain', 'get_balance', 'get_credit_history', 'get_domain', 'get_email', 'list_domains', 'list_emails', 'send_email', 'verify_domain'],
    );
    assert.equal(tools.length, 9);

    const bal = (await client.callTool({ name: 'get_balance', arguments: {} })) as { content: { text: string }[]; isError?: boolean };
    assert.ok(!bal.isError);
    assert.match(bal.content[0]!.text, /Crédits disponibles : 7/);

    const sent = (await client.callTool({
      name: 'send_email',
      arguments: { from: 'a@b.com', to: 'c@d.com', subject: 'S', text: 'T' },
    })) as { content: { text: string }[] };
    assert.match(sent.content[0]!.text, /em_stdio/);

    const denied = (await client.callTool({ name: 'list_domains', arguments: {} })) as { content: { text: string }[]; isError?: boolean };
    assert.equal(denied.isError, true);
    assert.ok(!denied.content[0]!.text.includes(KEY));

    assert.equal(seen.length, 3);
    assert.equal(seen[0]!.method, 'GET');
    assert.equal(seen[0]!.url, '/v1/billing/balance');
    assert.equal(seen[0]!.auth, `Bearer ${KEY}`);
    assert.match(seen[0]!.ua ?? '', /^zendou-mcp\/\d+\.\d+\.\d+$/);
    assert.equal(seen[1]!.method, 'POST');
    assert.deepEqual(JSON.parse(seen[1]!.body), { from: 'a@b.com', to: 'c@d.com', subject: 'S', text: 'T' });
  } finally {
    await client.close();
    http.close();
  }
  assert.ok(!stderr.includes(KEY), 'la clé ne doit pas figurer dans les journaux (stderr)');
});

test('binaire compilé sans clé : démarre, liste les 9 outils, chaque outil explique la configuration', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    env: { PATH: process.env.PATH ?? '' },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'stdio-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 9);
    assert.match(client.getInstructions() ?? '', /verify_domain/);
    const r = (await client.callTool({ name: 'get_balance', arguments: {} })) as { content: { text: string }[]; isError?: boolean };
    assert.equal(r.isError, true);
    assert.match(r.content[0]!.text, /ZENDOU_API_KEY/);
  } finally {
    await client.close();
  }
});
