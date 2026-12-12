import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDomain } from '../src/format.js';
import { INSTRUCTIONS } from '../src/server.js';

const FENCE = '```';

const demo = {
  id: 'd1',
  name: 'demo.kingreys.fr',
  status: 'PENDING',
  verifiedAt: null,
  createdAt: '2026-12-10',
  mailFromDomain: 'bounce.demo.kingreys.fr',
  mailFromStatus: 'PENDING',
  dkimRecords: [1, 2, 3].map((n) => ({
    type: 'CNAME',
    name: `tok${n}._domainkey.demo.kingreys.fr`,
    value: `tok${n}.dkim.amazonses.com`,
  })),
  recommendedRecords: [
    { type: 'TXT', name: '_dmarc.demo.kingreys.fr', value: 'v=DMARC1; p=none', purpose: 'DMARC', note: 'Note DMARC' },
    {
      type: 'MX',
      name: 'bounce.demo.kingreys.fr',
      value: 'feedback-smtp.eu-west-1.amazonses.com',
      priority: 10,
      purpose: 'MX',
      note: 'Note MX',
    },
    { type: 'TXT', name: 'bounce.demo.kingreys.fr', value: 'v=spf1 include:amazonses.com ~all', purpose: 'SPF', note: 'Note SPF' },
  ],
};

/** Découpe le rendu en blocs "Enregistrement N" (séparés par une ligne vide). */
function blocks(text: string): string[] {
  return text.split(/\n\n(?=Enregistrement \d+ :)/).filter((b) => b.startsWith('Enregistrement ') || b.includes('\nEnregistrement '));
}

function fenced(block: string): string[][] {
  const lines = block.split('\n');
  const out: string[][] = [];
  let cur: string[] | null = null;
  for (const l of lines) {
    if (l === FENCE) {
      if (cur) {
        out.push(cur);
        cur = null;
      } else cur = [];
    } else if (cur) cur.push(l);
  }
  return out;
}

test('formatDomain : ligne de zone DNS supposée', () => {
  const t = formatDomain(demo);
  assert.match(t, /^Zone DNS supposée : kingreys\.fr \(les noms ci-dessous sont relatifs à cette zone ; si votre zone est le domaine lui-même, utilisez le nom complet\)\.$/m);
  assert.ok(t.indexOf('Domaine MAIL FROM') < t.indexOf('Zone DNS supposée'));
});

test('formatDomain : nom relatif en bloc et nom complet en texte', () => {
  const t = formatDomain(demo);
  assert.ok(t.includes('Nom (nom complet : tok1._domainkey.demo.kingreys.fr) :\n```\ntok1._domainkey.demo\n```\nValeur :\n```\ntok1.dkim.amazonses.com\n```'));
  assert.ok(t.includes('\n```\nbounce.demo\n```\n'));
  assert.ok(t.includes('\n```\n_dmarc.demo\n```\n'));
});

test('formatDomain : ordre 1-3 DKIM puis 4 MX, 5 SPF, 6 DMARC', () => {
  const t = formatDomain(demo);
  const heads = t.match(/^Enregistrement \d+ : .*$/gm);
  assert.deepEqual(heads, [
    'Enregistrement 1 : CNAME',
    'Enregistrement 2 : CNAME',
    'Enregistrement 3 : CNAME',
    'Enregistrement 4 : MX, priorité 10',
    'Enregistrement 5 : TXT',
    'Enregistrement 6 : TXT',
  ]);
  const bs = blocks(t);
  assert.match(bs[3]!, /Rôle : MX/);
  assert.match(bs[4]!, /Rôle : SPF/);
  assert.match(bs[5]!, /Rôle : DMARC/);
});

test('formatDomain : chaque valeur seule dans son bloc, sans tableau', () => {
  const t = formatDomain(demo);
  const bs = blocks(t);
  assert.equal(bs.length, 6);
  for (const b of bs) {
    const f = fenced(b);
    assert.equal(f.length, 2, b);
    for (const content of f) assert.equal(content.length, 1, b);
  }
  assert.ok(!t.includes('|'));
  assert.ok(!/^.*(Valeur|Nom)[^:\n]*: \S/m.test(t.replace(/Nom \(nom complet : [^)]*\) :/g, 'Nom :')));
  assert.deepEqual(fenced(bs[4]!)[1], ['v=spf1 include:amazonses.com ~all']);
});

test('formatDomain : priorité uniquement sur le MX', () => {
  const t = formatDomain(demo);
  assert.equal(t.match(/priorité/g)?.length, 1);
  assert.match(t, /Enregistrement 4 : MX, priorité 10/);
});

test('formatDomain : Rôle et Note après le bloc Valeur', () => {
  const t = formatDomain(demo);
  const b = blocks(t)[3]!;
  assert.ok(b.endsWith('```\nRôle : MX\nNote : Note MX'));
  assert.ok(b.indexOf('Valeur :') < b.indexOf('Rôle :'));
  assert.ok(!blocks(t)[0]!.includes('Rôle'));
});

test('formatDomain : domaine apex, nom égal à la zone devient @', () => {
  const t = formatDomain({
    ...demo,
    name: 'kingreys.fr',
    dkimRecords: [{ type: 'TXT', name: 'kingreys.fr', value: 'x' }],
    recommendedRecords: [],
  });
  assert.ok(t.includes('Nom (nom complet : kingreys.fr) :\n```\n@\n```'));
  assert.match(t, /Enregistrements DNS recommandés \(MAIL FROM MX et SPF, DMARC\) : aucun\./);
});

test('formatDomain : sans zone (localhost, IP), nom complet et pas de ligne de zone', () => {
  for (const name of ['localhost', '192.168.1.10']) {
    const t = formatDomain({
      ...demo,
      name,
      dkimRecords: [{ type: 'CNAME', name: `a._domainkey.${name}`, value: 'v' }],
      recommendedRecords: [],
    });
    assert.ok(!t.includes('Zone DNS supposée'), name);
    assert.ok(t.includes(`Nom (nom complet : a._domainkey.${name}) :\n\`\`\`\na._domainkey.${name}\n\`\`\``), name);
  }
});

test('formatDomain : section DKIM vide', () => {
  const t = formatDomain({ ...demo, dkimRecords: [] });
  assert.match(t, /^Enregistrements DNS requis \(DKIM\) : aucun\.$/m);
  assert.match(t, /Enregistrement 1 : MX, priorité 10/);
});

test('formatDomain : nom complet sans point final, rôles inconnus à la fin', () => {
  const t = formatDomain({
    ...demo,
    dkimRecords: [],
    recommendedRecords: [
      { type: 'TXT', name: 'x.demo.kingreys.fr.', value: 'a', purpose: 'AUTRE' },
      { type: 'TXT', name: '_dmarc.demo.kingreys.fr', value: 'b', purpose: 'DMARC' },
    ],
  });
  assert.match(t, /Enregistrement 1 : TXT\nNom \(nom complet : _dmarc\.demo\.kingreys\.fr\)/);
  assert.match(t, /Enregistrement 2 : TXT\nNom \(nom complet : x\.demo\.kingreys\.fr\) :\n```\nx\.demo\n```/);
});

test('instructions : paragraphe de présentation des enregistrements DNS', () => {
  assert.ok(INSTRUCTIONS.includes('Quand tu affiches des enregistrements DNS, présente chaque enregistrement séparément'));
  assert.ok(INSTRUCTIONS.includes('Si le domaine est géré chez Cloudflare, rappelle de mettre les CNAME en DNS only (nuage gris).'));
  assert.ok(INSTRUCTIONS.indexOf('Domaine : add_domain') < INSTRUCTIONS.indexOf('Quand tu affiches'));
});
