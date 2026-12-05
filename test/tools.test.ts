import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ZendouClient } from '../src/client.js';
import { createServer, VERSION } from '../src/server.js';

const KEY = 'zd_live_SECRETSECRETSECRET1234567890';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const impl = (async (input: URL | string, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: { ...((init?.headers as Record<string, string>) ?? {}) },
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { calls, impl };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

async function connect(opts: { apiKey?: string | undefined; apiUrl?: string; fetchImpl: typeof fetch }) {
  const zc = new ZendouClient({
    apiKey: 'apiKey' in opts ? opts.apiKey : KEY,
    apiUrl: opts.apiUrl,
    userAgent: `zendou-mcp/${VERSION}`,
    fetchImpl: opts.fetchImpl,
  });
  const server = createServer(zc);
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  return { text: res.content.map((c) => c.text).join('\n'), isError: res.isError === true };
}

test('send_email : URL, méthode, en-têtes et corps exacts', async () => {
  const f = mockFetch(() => json(202, { id: 'em_abc', status: 'queued' }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', {
    from: 'Zendou <noreply@exemple.com>',
    to: 'mariama@exemple.com',
    subject: 'Bonjour',
    html: '<p>Salut</p>',
    text: 'Salut',
    replyTo: 'aide@exemple.com',
    headers: { 'X-Campagne': 'test' },
  });
  assert.equal(r.isError, false);
  assert.match(r.text, /em_abc/);
  assert.equal(f.calls.length, 1);
  const k = f.calls[0]!;
  assert.equal(k.url, 'https://api.zendou.app/v1/emails');
  assert.equal(k.method, 'POST');
  assert.equal(k.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(k.headers['User-Agent'], `zendou-mcp/${VERSION}`);
  assert.equal(k.headers['Content-Type'], 'application/json');
  assert.deepEqual(k.body, {
    from: 'Zendou <noreply@exemple.com>',
    to: 'mariama@exemple.com',
    subject: 'Bonjour',
    html: '<p>Salut</p>',
    text: 'Salut',
    replyTo: 'aide@exemple.com',
    headers: { 'X-Campagne': 'test' },
  });
});

test('send_email : les champs facultatifs absents ne sont pas envoyés', async () => {
  const f = mockFetch(() => json(202, { id: 'em_1', status: 'queued' }));
  const c = await connect({ fetchImpl: f.impl });
  await call(c, 'send_email', { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' });
  assert.deepEqual(f.calls[0]!.body, { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' });
});

test('get_balance', async () => {
  const f = mockFetch(() => json(200, { balance: 42, totalPurchased: 40, totalGifted: 10, totalConsumed: 8 }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_balance');
  assert.match(r.text, /Crédits disponibles : 42/);
  const k = f.calls[0]!;
  assert.equal(k.url, 'https://api.zendou.app/v1/billing/balance');
  assert.equal(k.method, 'GET');
  assert.equal(k.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(k.headers['User-Agent'], `zendou-mcp/${VERSION}`);
  assert.equal(k.body, undefined);
});

test('list_emails : filtres en paramètres de requête', async () => {
  const f = mockFetch(() =>
    json(200, {
      items: [
        {
          publicId: 'em_1',
          fromAddress: 'a@b.com',
          toAddress: 'c@d.com',
          subject: 'Salut',
          status: 'DELIVERED',
          channel: 'API',
          queuedAt: '2026-10-01T10:00:00Z',
          sentAt: null,
          deliveredAt: null,
          lastEventAt: '2026-10-01T10:00:05Z',
        },
      ],
      total: 1,
      page: 2,
      limit: 5,
      totalPages: 1,
    }),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'list_emails', {
    status: 'DELIVERED',
    channel: 'API',
    page: 2,
    limit: 5,
    from: '2026-10-01',
    to: '2026-10-31',
    q: 'salut',
  });
  assert.match(r.text, /em_1/);
  assert.match(r.text, /DELIVERED/);
  const u = new URL(f.calls[0]!.url);
  assert.equal(u.origin + u.pathname, 'https://api.zendou.app/v1/emails');
  assert.equal(f.calls[0]!.method, 'GET');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    status: 'DELIVERED',
    channel: 'API',
    page: '2',
    limit: '5',
    from: '2026-10-01',
    to: '2026-10-31',
    q: 'salut',
  });
});

test('list_emails : sans filtre, aucune query ; bornes validées par le schéma', async () => {
  const f = mockFetch(() => json(200, { items: [], total: 0, page: 1, limit: 20, totalPages: 0 }));
  const c = await connect({ fetchImpl: f.impl });
  await call(c, 'list_emails');
  assert.equal(f.calls[0]!.url, 'https://api.zendou.app/v1/emails');
  for (const bad of [{ limit: 101 }, { limit: 0 }, { status: 'NOPE' }, { channel: 'FAX' }, { page: 0 }]) {
    const before = f.calls.length;
    let failed = false;
    try {
      const r = await call(c, 'list_emails', bad);
      failed = r.isError;
    } catch {
      failed = true;
    }
    assert.ok(failed, `entrée refusée : ${JSON.stringify(bad)}`);
    assert.equal(f.calls.length, before, 'aucun appel réseau pour une entrée invalide');
  }
});

test('get_email', async () => {
  const f = mockFetch(() =>
    json(200, {
      publicId: 'em_9',
      fromAddress: 'a@b.com',
      toAddress: 'c@d.com',
      subject: 'S',
      status: 'BOUNCED',
      channel: 'SMTP',
      queuedAt: 'q',
      sentAt: 's',
      deliveredAt: null,
      lastEventAt: 'l',
      errorMessage: 'Boîte pleine',
      sesMessageId: 'ses-1',
      smtpCredentialId: 'cred-1',
    }),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_email', { publicId: 'em_9' });
  assert.match(r.text, /Boîte pleine/);
  assert.match(r.text, /ses-1/);
  assert.equal(f.calls[0]!.url, 'https://api.zendou.app/v1/emails/em_9');
  assert.equal(f.calls[0]!.method, 'GET');
  assert.equal(f.calls[0]!.headers.Authorization, `Bearer ${KEY}`);
});

test('get_email : identifiant encodé dans le chemin', async () => {
  const f = mockFetch(() => json(404, { statusCode: 404, error: 'Not Found', message: 'Email introuvable', errors: ['Email introuvable'] }));
  const c = await connect({ fetchImpl: f.impl });
  await call(c, 'get_email', { publicId: '../domains' });
  assert.equal(f.calls[0]!.url, 'https://api.zendou.app/v1/emails/..%2Fdomains');
});

test('list_domains', async () => {
  const f = mockFetch(() =>
    json(200, [{ id: 'd1', name: 'exemple.com', status: 'VERIFIED', verifiedAt: '2026-10-01', createdAt: '2026-09-30' }]),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'list_domains');
  assert.match(r.text, /exemple\.com/);
  assert.match(r.text, /id d1/);
  assert.equal(f.calls[0]!.url, 'https://api.zendou.app/v1/domains');
  assert.equal(f.calls[0]!.method, 'GET');
});

test('get_domain : enregistrements DNS prêts à copier', async () => {
  const f = mockFetch(() =>
    json(200, {
      id: 'd1',
      name: 'exemple.com',
      status: 'PENDING',
      verifiedAt: null,
      createdAt: '2026-09-30',
      mailFromDomain: 'mail.exemple.com',
      mailFromStatus: 'PENDING',
      dkimRecords: [{ type: 'CNAME', name: 'abc._domainkey.exemple.com', value: 'abc.dkim.amazonses.com' }],
      recommendedRecords: [
        { type: 'TXT', name: '_dmarc.exemple.com', value: 'v=DMARC1; p=none', purpose: 'DMARC', note: 'Recommandé' },
        { type: 'MX', name: 'mail.exemple.com', value: 'feedback-smtp.amazonses.com', priority: 10, purpose: 'MAIL FROM' },
      ],
    }),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_domain', { id: 'd1' });
  assert.match(r.text, /abc\._domainkey\.exemple\.com/);
  assert.match(r.text, /abc\.dkim\.amazonses\.com/);
  assert.match(r.text, /v=DMARC1; p=none/);
  assert.match(r.text, /priorité 10/);
  assert.match(r.text, /mail\.exemple\.com/);
  assert.equal(f.calls[0]!.url, 'https://api.zendou.app/v1/domains/d1');
});

test('ZENDOU_API_URL : avec ou sans slash final, et suffixe /v1 toléré', async () => {
  for (const apiUrl of ['http://localhost:9999', 'http://localhost:9999/', 'http://localhost:9999///', 'http://localhost:9999/v1', 'http://localhost:9999/v1/']) {
    const f = mockFetch(() => json(200, { balance: 1, totalPurchased: 1, totalGifted: 0, totalConsumed: 0 }));
    const c = await connect({ fetchImpl: f.impl, apiUrl });
    await call(c, 'get_balance');
    assert.equal(f.calls[0]!.url, 'http://localhost:9999/v1/billing/balance', apiUrl);
  }
});

// Familles d'erreurs.
const errBody = (statusCode: number, message: string, extra: Record<string, unknown> = {}) => ({
  statusCode,
  error: 'Err',
  message,
  errors: [message],
  ...extra,
});

test('erreur 401', async () => {
  const f = mockFetch(() => json(401, errBody(401, 'Clé API invalide ou révoquée')));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_balance');
  assert.equal(r.isError, true);
  assert.match(r.text, /Clé API invalide ou révoquée/);
  assert.match(r.text, /401/);
});

test('erreur 403 compte suspendu', async () => {
  const f = mockFetch(() => json(403, errBody(403, 'Ce compte est suspendu')));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' });
  assert.equal(r.isError, true);
  assert.match(r.text, /Ce compte est suspendu/);
});

test('erreur 403 sans lecture : explique comment créer une clé avec la lecture', async () => {
  const msg = "Cette clé API n'a pas l'autorisation de lecture : créez une clé avec la lecture autorisée.";
  const f = mockFetch(() => json(403, errBody(403, msg)));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'list_emails');
  assert.equal(r.isError, true);
  assert.ok(r.text.includes(msg));
  assert.match(r.text, /tableau de bord/);
  assert.match(r.text, /Autoriser la lecture/);
});

test('erreur 403 avec code (CREDENTIAL_DOMAIN_OUT_OF_SCOPE)', async () => {
  const f = mockFetch(() => json(403, errBody(403, 'Ce domaine est hors de la portée de cette clé', { code: 'CREDENTIAL_DOMAIN_OUT_OF_SCOPE' })));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' });
  assert.equal(r.isError, true);
  assert.match(r.text, /CREDENTIAL_DOMAIN_OUT_OF_SCOPE/);
  assert.match(r.text, /hors de la portée/);
});

test('erreur 404', async () => {
  const f = mockFetch(() => json(404, errBody(404, 'Domaine introuvable')));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_domain', { id: 'nope' });
  assert.equal(r.isError, true);
  assert.match(r.text, /Domaine introuvable/);
});

test('erreur 402 crédits insuffisants', async () => {
  const f = mockFetch(() => json(402, errBody(402, 'Crédits insuffisants', { code: 'INSUFFICIENT_CREDITS' })));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' });
  assert.equal(r.isError, true);
  assert.match(r.text, /Crédits insuffisants/);
  assert.match(r.text, /INSUFFICIENT_CREDITS/);
});

test('erreur 429 : donne le délai', async () => {
  const f = mockFetch(() => json(429, errBody(429, 'Trop de requêtes'), { 'retry-after': '17' }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_balance');
  assert.equal(r.isError, true);
  assert.match(r.text, /17 seconde/);
});

test('erreur 400 avec plusieurs messages', async () => {
  const f = mockFetch(() => json(400, { statusCode: 400, error: 'Bad Request', message: 'Requête invalide', errors: ['Requête invalide', "Le destinataire n'est pas valide"] }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', { from: 'a@b.com', to: 'x', subject: 's', text: 't' });
  assert.equal(r.isError, true);
  assert.match(r.text, /destinataire n'est pas valide/);
});

test('erreur 400 au format réel du backend : message === errors.join(" "), sans doublon', async () => {
  const errors = ['Le champ subject est requis', "Le destinataire n'est pas valide"];
  const f = mockFetch(() => json(400, { statusCode: 400, error: 'Bad Request', message: errors.join(' '), errors }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', { from: 'a@b.com', to: 'x', subject: 's', text: 't' });
  assert.equal(r.isError, true);
  assert.equal(r.text.split('Le champ subject est requis').length - 1, 1);
  assert.equal(r.text.split("Le destinataire n'est pas valide").length - 1, 1);
});

test('réponse trop grosse : refus immédiat sur content-length', async () => {
  const f = mockFetch(() => json(200, { balance: 1 }, { 'content-length': String(6 * 1024 * 1024) }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_balance');
  assert.equal(r.isError, true);
  assert.match(r.text, /dépasse 5 Mo/);
});

test('réponse trop grosse : lecture en flux interrompue au plafond', async () => {
  let pulled = 0;
  const chunk = new Uint8Array(1024 * 1024).fill(97);
  const f = mockFetch(
    () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            pulled++;
            if (pulled > 50) controller.close();
            else controller.enqueue(chunk);
          },
        }),
        { status: 200 },
      ),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_balance');
  assert.equal(r.isError, true);
  assert.match(r.text, /dépasse 5 Mo/);
  assert.ok(pulled < 20, `lu ${pulled} Mo avant l'arrêt`);
});

test('http:// refusé hors localhost et 127.0.0.1, aucun appel réseau', async () => {
  for (const apiUrl of ['http://api.exemple.com', 'http://192.168.1.10:3000']) {
    const f = mockFetch(() => json(200, {}));
    const c = await connect({ fetchImpl: f.impl, apiUrl });
    const r = await call(c, 'get_balance');
    assert.equal(r.isError, true, apiUrl);
    assert.match(r.text, /https:\/\//);
    assert.match(r.text, /ZENDOU_API_URL/);
    assert.equal(f.calls.length, 0);
    assert.ok(!r.text.includes(KEY));
  }
});

test('ZENDOU_API_URL sans schéma : message français, pas « Erreur inattendue »', async () => {
  for (const apiUrl of ['api.zendou.app', 'ftp://exemple.com']) {
    const f = mockFetch(() => json(200, {}));
    const c = await connect({ fetchImpl: f.impl, apiUrl });
    const r = await call(c, 'get_balance');
    assert.equal(r.isError, true, apiUrl);
    assert.match(r.text, /Vérifiez la variable ZENDOU_API_URL/);
    assert.doesNotMatch(r.text, /Erreur inattendue/);
    assert.equal(f.calls.length, 0);
  }
});

test('redirections refusées : fetch appelé avec redirect: "error"', async () => {
  let redirect: RequestRedirect | undefined;
  const impl = (async (_u: URL | string, init?: RequestInit) => {
    redirect = init?.redirect;
    return json(200, { balance: 1, totalPurchased: 1, totalGifted: 0, totalConsumed: 0 });
  }) as typeof fetch;
  const c = await connect({ fetchImpl: impl });
  await call(c, 'get_balance');
  assert.equal(redirect, 'error');
});

test('description de send_email : mentionne queued et suppressed', async () => {
  const f = mockFetch(() => json(200, {}));
  const c = await connect({ fetchImpl: f.impl });
  const tools = (await c.listTools()).tools;
  const t = tools.find((x) => x.name === 'send_email')!;
  assert.match(t.description ?? '', /queued/);
  assert.match(t.description ?? '', /suppressed/);
});

test('erreur réseau et corps non JSON', async () => {
  const f1 = mockFetch(() => {
    throw new TypeError('fetch failed');
  });
  const c1 = await connect({ fetchImpl: f1.impl });
  const r1 = await call(c1, 'get_balance');
  assert.equal(r1.isError, true);
  assert.match(r1.text, /Impossible de joindre/);

  const f2 = mockFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));
  const c2 = await connect({ fetchImpl: f2.impl });
  const r2 = await call(c2, 'get_balance');
  assert.equal(r2.isError, true);
  assert.match(r2.text, /502/);
});

test('clé absente : erreur claire en français, aucun appel réseau', async () => {
  for (const apiKey of [undefined, '', '   ']) {
    const f = mockFetch(() => json(200, {}));
    const c = await connect({ apiKey, fetchImpl: f.impl });
    const tools = (await c.listTools()).tools;
    assert.equal(tools.length, 9);
    for (const [name, args] of [
      ['send_email', { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' }],
      ['get_balance', {}],
      ['list_emails', {}],
      ['get_email', { publicId: 'x' }],
      ['list_domains', {}],
      ['get_domain', { id: 'x' }],
      ['get_credit_history', {}],
      ['add_domain', { name: 'mail.exemple.com' }],
      ['verify_domain', { id: 'x' }],
    ] as const) {
      const r = await call(c, name, args);
      assert.equal(r.isError, true, name);
      assert.match(r.text, /ZENDOU_API_KEY/);
      assert.match(r.text, /Clés API/);
    }
    assert.equal(f.calls.length, 0);
  }
});

test('la clé n\'apparaît jamais dans une sortie, même si le backend la renvoie', async () => {
  const echo = (status: number) =>
    mockFetch(() =>
      json(status, status === 200 ? { balance: KEY, totalPurchased: 1, totalGifted: 0, totalConsumed: 0 } : errBody(status, `Clé ${KEY} refusée`, { code: `C_${KEY}` })),
    );
  for (const status of [200, 401, 403, 404, 429, 402]) {
    const f = echo(status);
    const c = await connect({ fetchImpl: f.impl });
    const r = await call(c, 'get_balance');
    assert.ok(!r.text.includes(KEY), `statut ${status}`);
    assert.ok(!r.text.includes('SECRETSECRET'), `statut ${status}`);
  }
  // Nouveaux outils : la clé renvoyée par le backend est masquée.
  const leak = mockFetch(() => json(200, { id: KEY, name: KEY, status: KEY, items: [{ delta: 1, reason: KEY, reference: KEY, createdAt: KEY }], total: 1, page: 1, limit: 1, totalPages: 1 }));
  const cl = await connect({ fetchImpl: leak.impl });
  for (const [name, args] of [
    ['get_credit_history', {}],
    ['add_domain', { name: 'mail.exemple.com' }],
    ['verify_domain', { id: 'd1' }],
  ] as const) {
    const out = await call(cl, name, args);
    assert.ok(!out.text.includes(KEY), name);
    assert.ok(!out.text.includes('SECRETSECRET'), name);
  }
  // Échec réseau dont le message contient la clé.
  const f = mockFetch(() => {
    throw new Error(`boom ${KEY}`);
  });
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_balance');
  assert.ok(!r.text.includes(KEY));
});

test('liste d\'outils exacte et descriptions en français précises', async () => {
  const c = await connect({ fetchImpl: mockFetch(() => json(200, {})).impl });
  const tools = (await c.listTools()).tools;
  assert.deepEqual(tools.map((t) => t.name).sort(), ['add_domain', 'get_balance', 'get_credit_history', 'get_domain', 'get_email', 'list_domains', 'list_emails', 'send_email', 'verify_domain']);
  const send = tools.find((t) => t.name === 'send_email')!;
  for (const needle of ['un seul destinataire', '128', 'vérifié', 'List-Unsubscribe', 'X-SES-']) {
    assert.ok(send.description!.toLowerCase().includes(needle.toLowerCase()), needle);
  }
});

test('get_credit_history : route, pagination et motifs en français', async () => {
  const f = mockFetch(() =>
    json(200, {
      items: [
        { delta: 1000, reason: 'TOPUP', reference: 'tp_1', createdAt: '2026-12-01T10:00:00Z' },
        { delta: -2500, reason: 'TOPUP_REFUND', reference: null, createdAt: '2026-12-01T09:00:00Z' },
        { delta: 1000, reason: 'WELCOME_BONUS', reference: null, createdAt: '2026-11-30T09:00:00Z' },
        { delta: 50, reason: 'ADMIN_GRANT', reference: null, createdAt: '2026-11-29T09:00:00Z' },
        { delta: -1, reason: 'SEND', reference: 'em_1', createdAt: '2026-11-28T09:00:00Z' },
        { delta: 1, reason: 'SEND_REFUND', reference: 'em_1', createdAt: '2026-11-28T09:01:00Z' },
        { delta: 7, reason: 'NOUVEAU_MOTIF', reference: null, createdAt: '2026-11-27T09:00:00Z' },
      ],
      total: 7,
      page: 2,
      limit: 20,
      totalPages: 1,
    }),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_credit_history', { page: 2, limit: 20 });
  assert.equal(r.isError, false);
  const k = f.calls[0]!;
  assert.equal(k.method, 'GET');
  assert.equal(k.url, 'https://api.zendou.app/v1/billing/entries?page=2&limit=20');
  assert.equal(k.body, undefined);
  assert.match(r.text, /\+1000 crédit\(s\) \| achat de crédits \| référence tp_1/);
  assert.match(r.text, /-2500 crédit\(s\) \| remboursement d'un achat/);
  assert.match(r.text, /crédits de bienvenue/);
  assert.match(r.text, /ajout par l'équipe Zendou/);
  assert.match(r.text, /-1 crédit\(s\) \| envoi \| référence em_1/);
  assert.match(r.text, /\+1 crédit\(s\) \| remboursement \(envoi échoué\)/);
  assert.match(r.text, /\+7 crédit\(s\) \| NOUVEAU_MOTIF/);
});

test('get_credit_history : sans paramètre, aucune query ; bornes validées', async () => {
  const f = mockFetch(() => json(200, { items: [], total: 0, page: 1, limit: 20, totalPages: 0 }));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'get_credit_history');
  assert.equal(f.calls[0]!.url, 'https://api.zendou.app/v1/billing/entries');
  assert.match(r.text, /Aucun mouvement/);
  for (const args of [{ page: 0 }, { limit: 101 }]) {
    assert.equal((await call(c, 'get_credit_history', args)).isError, true);
  }
  assert.equal(f.calls.length, 1);
});

test('add_domain : POST /v1/domains avec { name }, rendu comme get_domain', async () => {
  const f = mockFetch(() =>
    json(201, {
      id: 'd9',
      name: 'mail.exemple.com',
      status: 'PENDING',
      verifiedAt: null,
      createdAt: '2026-12-05',
      mailFromDomain: 'bounce.mail.exemple.com',
      mailFromStatus: 'PENDING',
      dkimRecords: [{ type: 'CNAME', name: 'a._domainkey.mail.exemple.com', value: 'a.dkim.amazonses.com' }],
      recommendedRecords: [],
    }),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'add_domain', { name: 'mail.exemple.com' });
  assert.equal(r.isError, false);
  const k = f.calls[0]!;
  assert.equal(k.method, 'POST');
  assert.equal(k.url, 'https://api.zendou.app/v1/domains');
  assert.deepEqual(k.body, { name: 'mail.exemple.com' });
  assert.match(r.text, /Domaine mail\.exemple\.com \(id d9\)/);
  assert.match(r.text, /a\.dkim\.amazonses\.com/);
});

test('add_domain : erreurs 403, 409 et 429 avec le message du backend', async () => {
  for (const [status, message, extra] of [
    [403, "Cette clé API n'a pas la permission de gérer les domaines.", /HTTP 403/],
    [409, 'Ce domaine est déjà utilisé.', /HTTP 409/],
    [429, 'Trop de domaines ajoutés.', /30 seconde/],
  ] as const) {
    const f = mockFetch(() => json(status, errBody(status, message), status === 429 ? { 'retry-after': '30' } : {}));
    const c = await connect({ fetchImpl: f.impl });
    const r = await call(c, 'add_domain', { name: 'x.exemple.com' });
    assert.equal(r.isError, true, String(status));
    assert.ok(r.text.includes(message), String(status));
    assert.match(r.text, extra);
  }
});

test('verify_domain : POST /v1/domains/:id/check, id encodé, résultat formaté', async () => {
  const f = mockFetch(() =>
    json(200, { id: 'd 1/x', status: 'VERIFIED', verifiedAt: '2026-12-05T10:00:00Z', mailFromStatus: 'SUCCESS' }),
  );
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'verify_domain', { id: 'd 1/x' });
  assert.equal(r.isError, false);
  const k = f.calls[0]!;
  assert.equal(k.method, 'POST');
  assert.equal(k.url, 'https://api.zendou.app/v1/domains/d%201%2Fx/check');
  assert.equal(k.body, undefined);
  assert.match(r.text, /Statut : VERIFIED/);
  assert.match(r.text, /Statut MAIL FROM : SUCCESS/);
  assert.match(r.text, /est vérifié/);

  const f2 = mockFetch(() => json(200, { id: 'd2', status: 'PENDING', verifiedAt: null, mailFromStatus: null }));
  const c2 = await connect({ fetchImpl: f2.impl });
  const r2 = await call(c2, 'verify_domain', { id: 'd2' });
  assert.match(r2.text, /Statut : PENDING/);
  assert.match(r2.text, /pas encore vérifié/);
});

test('verify_domain : erreur 403 transmise avec le message du backend', async () => {
  const msg = "Cette clé API n'a pas la permission de gérer les domaines.";
  const f = mockFetch(() => json(403, errBody(403, msg)));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'verify_domain', { id: 'd1' });
  assert.equal(r.isError, true);
  assert.ok(r.text.includes(msg));
  assert.match(r.text, /HTTP 403/);
});

test('annotations des nouveaux outils', async () => {
  const c = await connect({ fetchImpl: mockFetch(() => json(200, {})).impl });
  const tools = (await c.listTools()).tools;
  const a = (n: string) => tools.find((t) => t.name === n)!.annotations!;
  assert.equal(a('get_credit_history').readOnlyHint, true);
  assert.deepEqual(
    [a('add_domain').readOnlyHint, a('add_domain').destructiveHint, a('add_domain').idempotentHint],
    [false, false, false],
  );
  assert.deepEqual(
    [a('verify_domain').readOnlyHint, a('verify_domain').destructiveHint, a('verify_domain').idempotentHint],
    [false, false, true],
  );
});

test('send_email : 403 SEND_NOT_ALLOWED transmis avec message et code', async () => {
  const msg = "Cette clé API n'a pas l'autorisation d'envoyer : créez une clé avec l'envoi autorisé.";
  const f = mockFetch(() => json(403, errBody(403, msg, { code: 'SEND_NOT_ALLOWED' })));
  const c = await connect({ fetchImpl: f.impl });
  const r = await call(c, 'send_email', { from: 'a@b.com', to: 'c@d.com', subject: 's', text: 't' });
  assert.equal(r.isError, true);
  assert.match(r.text, /HTTP 403/);
  assert.match(r.text, /SEND_NOT_ALLOWED/);
  assert.ok(r.text.includes(msg));
});

test('send_email : la description cite la permission Envoi et exige la confirmation', async () => {
  const c = await connect({ fetchImpl: mockFetch(() => json(200, {})).impl });
  const t = (await c.listTools()).tools.find((x) => x.name === 'send_email');
  assert.match(t!.description ?? '', /« Envoi »/);
  assert.match(t!.description ?? '', /confirmer par l'utilisateur/);
  assert.match(t!.description ?? '', /contenu lu/);
  assert.match(t!.description ?? '', /SEND_NOT_ALLOWED/);
});

test('le serveur expose ses instructions à l’initialisation', async () => {
  const c = await connect({ fetchImpl: mockFetch(() => json(200, {})).impl });
  const ins = c.getInstructions() ?? '';
  for (const k of ['add_domain', 'verify_domain', 'confirmation', 'get_balance', 'Assistants IA (MCP)', 'https://zendou.app/docs/mcp']) {
    assert.ok(ins.includes(k), `instructions sans « ${k} »`);
  }
  assert.ok(ins.split('\n').length <= 15);
});
