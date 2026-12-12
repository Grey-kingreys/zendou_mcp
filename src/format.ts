import { getDomain } from 'tldts';
import { ZendouError } from './client.js';

type Obj = Record<string, unknown>;

const str = (v: unknown): string => (v === null || v === undefined || v === '' ? '-' : String(v));

const STATUS_LABELS: Record<string, string> = {
  QUEUED: "en file d'attente",
  SENT: 'envoyé',
  DELIVERED: 'délivré',
  BOUNCED: 'rejeté par le destinataire (rebond)',
  COMPLAINED: 'signalé comme indésirable',
  REJECTED: 'refusé',
  FAILED: 'échec',
  SUPPRESSED: 'supprimé (adresse sur liste de suppression)',
};

function statusLabel(s: unknown): string {
  const key = String(s);
  return STATUS_LABELS[key] ? `${key} (${STATUS_LABELS[key]})` : str(s);
}

export function formatSend(r: Obj): string {
  return `Email accepté pour envoi.\nIdentifiant : ${str(r.id)}\nStatut : ${statusLabel(r.status)}\nUtilisez get_email avec cet identifiant pour suivre la livraison (clé avec lecture requise).`;
}

export function formatBalance(r: Obj): string {
  return [
    `Crédits disponibles : ${str(r.balance)}`,
    `Total acheté : ${str(r.totalPurchased)}`,
    `Total offert : ${str(r.totalGifted)}`,
    `Total consommé : ${str(r.totalConsumed)}`,
  ].join('\n');
}

export function formatEmailList(r: Obj): string {
  const items = Array.isArray(r.items) ? (r.items as Obj[]) : [];
  const head = `${str(r.total)} email(s) au total, page ${str(r.page)} sur ${str(r.totalPages)} (${str(r.limit)} par page).`;
  if (items.length === 0) return `${head}\nAucun email ne correspond.`;
  const lines = items.map(
    (e) =>
      `- ${str(e.publicId)} | ${statusLabel(e.status)} | de ${str(e.fromAddress)} à ${str(e.toAddress)} | « ${str(e.subject)} » | canal ${str(e.channel)} | mis en file ${str(e.queuedAt)} | dernier événement ${str(e.lastEventAt)}`,
  );
  return `${head}\n${lines.join('\n')}`;
}

export function formatEmail(e: Obj): string {
  const lines = [
    `Email ${str(e.publicId)}`,
    `Statut : ${statusLabel(e.status)}`,
    `De : ${str(e.fromAddress)}`,
    `À : ${str(e.toAddress)}`,
    `Sujet : ${str(e.subject)}`,
    `Canal : ${str(e.channel)}`,
    `Mis en file : ${str(e.queuedAt)}`,
    `Envoyé : ${str(e.sentAt)}`,
    `Délivré : ${str(e.deliveredAt)}`,
    `Dernier événement : ${str(e.lastEventAt)}`,
  ];
  if (e.errorMessage) lines.push(`Message d'erreur : ${str(e.errorMessage)}`);
  if (e.sesMessageId) lines.push(`Identifiant SES : ${str(e.sesMessageId)}`);
  if (e.smtpCredentialId) lines.push(`Identifiant SMTP : ${str(e.smtpCredentialId)}`);
  return lines.join('\n');
}

export function formatDomainList(r: unknown): string {
  const items = Array.isArray(r) ? (r as Obj[]) : [];
  if (items.length === 0) return 'Aucun domaine enregistré sur ce compte (ou aucun dans la portée de cette clé).';
  const lines = items.map(
    (d) =>
      `- ${str(d.name)} | id ${str(d.id)} | statut ${str(d.status)} | vérifié le ${str(d.verifiedAt)} | créé le ${str(d.createdAt)}`,
  );
  return `${items.length} domaine(s) :\n${lines.join('\n')}`;
}

const FENCE = '```';
const RECOMMENDED_ORDER = ['MX', 'SPF', 'DMARC'];

function relativeName(full: string, zone: string | null): string {
  if (zone === null) return full;
  if (full === zone) return '@';
  return full.endsWith(`.${zone}`) ? full.slice(0, -(zone.length + 1)) : full;
}

function sortRecommended(list: Obj[]): Obj[] {
  const rank = (r: Obj): number => {
    const i = RECOMMENDED_ORDER.indexOf(String(r.purpose));
    return i === -1 ? RECOMMENDED_ORDER.length : i;
  };
  return list
    .map((r, i) => ({ r, i }))
    .sort((x, y) => rank(x.r) - rank(y.r) || x.i - y.i)
    .map((x) => x.r);
}

function formatRecords(
  title: string,
  list: Obj[],
  withPurpose: boolean,
  zone: string | null,
  start: number,
): string[] {
  if (list.length === 0) return [`${title} aucun.`];
  const out = [`${title}`];
  list.forEach((r, idx) => {
    const full = str(r.name).replace(/\.$/, '');
    const prio = r.priority !== undefined && r.priority !== null ? `, priorité ${str(r.priority)}` : '';
    out.push('');
    out.push(`Enregistrement ${start + idx} : ${str(r.type)}${prio}`);
    out.push(`Nom (nom complet : ${full}) :`);
    out.push(FENCE, relativeName(full, zone), FENCE);
    out.push('Valeur :');
    out.push(FENCE, str(r.value), FENCE);
    if (withPurpose) {
      if (r.purpose) out.push(`Rôle : ${str(r.purpose)}`);
      if (r.note) out.push(`Note : ${str(r.note)}`);
    }
  });
  return out;
}

export function formatDomain(d: Obj): string {
  const zone = typeof d.name === 'string' ? getDomain(d.name) : null;
  const dkim = Array.isArray(d.dkimRecords) ? (d.dkimRecords as Obj[]) : [];
  const recommended = sortRecommended(Array.isArray(d.recommendedRecords) ? (d.recommendedRecords as Obj[]) : []);
  const lines = [
    `Domaine ${str(d.name)} (id ${str(d.id)})`,
    `Statut : ${str(d.status)}`,
    `Vérifié le : ${str(d.verifiedAt)}`,
    `Créé le : ${str(d.createdAt)}`,
    `Domaine MAIL FROM : ${str(d.mailFromDomain)} (statut ${str(d.mailFromStatus)})`,
  ];
  if (zone) {
    lines.push(
      `Zone DNS supposée : ${zone} (les noms ci-dessous sont relatifs à cette zone ; si votre zone est le domaine lui-même, utilisez le nom complet).`,
    );
  }
  lines.push(
    ...formatRecords('Enregistrements DNS requis (DKIM) :', dkim, false, zone, 1),
    ...formatRecords('Enregistrements DNS recommandés (MAIL FROM MX et SPF, DMARC) :', recommended, true, zone, dkim.length + 1),
  );
  return lines.join('\n');
}

const REASON_LABELS: Record<string, string> = {
  TOPUP: 'achat de crédits',
  TOPUP_REFUND: "remboursement d'un achat",
  WELCOME_BONUS: 'crédits de bienvenue',
  ADMIN_GRANT: "ajout par l'équipe Zendou",
  SEND: 'envoi',
  SEND_REFUND: 'remboursement (envoi échoué)',
};

export function formatCreditHistory(r: Obj): string {
  const items = Array.isArray(r.items) ? (r.items as Obj[]) : [];
  const head = `${str(r.total)} mouvement(s) au total, page ${str(r.page)} sur ${str(r.totalPages)} (${str(r.limit)} par page).`;
  if (items.length === 0) return `${head}\nAucun mouvement de crédits.`;
  const lines = items.map((e) => {
    const n = Number(e.delta);
    const delta = Number.isFinite(n) ? (n > 0 ? `+${n}` : String(n)) : str(e.delta);
    const reason = REASON_LABELS[String(e.reason)] ?? str(e.reason);
    const ref = e.reference ? ` | référence ${str(e.reference)}` : '';
    return `- ${str(e.createdAt)} | ${delta} crédit(s) | ${reason}${ref}`;
  });
  return `${head}\n${lines.join('\n')}`;
}

export function formatDomainCheck(r: Obj): string {
  const verified = r.status === 'VERIFIED';
  return [
    `Vérification lancée pour le domaine (id ${str(r.id)}).`,
    `Statut : ${str(r.status)}`,
    `Vérifié le : ${str(r.verifiedAt)}`,
    `Statut MAIL FROM : ${str(r.mailFromStatus)}`,
    verified
      ? 'Le domaine est vérifié : il peut servir à envoyer des emails.'
      : "Le domaine n'est pas encore vérifié : les enregistrements DNS peuvent mettre du temps à se propager. Utilisez get_domain pour revoir les enregistrements à créer, puis relancez verify_domain plus tard.",
  ].join('\n');
}

const READ_HELP =
  'Pour utiliser cet outil, créez une nouvelle clé API dans le tableau de bord Zendou (menu Clés API) en cochant « Autoriser la lecture », ' +
  'puis mettez-la dans ZENDOU_API_KEY. La lecture se choisit à la création de la clé et ne peut pas être ajoutée ensuite.';

/** Transforme une erreur en texte d'erreur d'outil lisible, en français. */
export function describeError(err: unknown): string {
  if (!(err instanceof ZendouError)) {
    return 'Erreur inattendue dans le serveur MCP Zendou. Réessayez ; si le problème persiste, signalez-le.';
  }
  if (err.status === undefined) return err.message;
  const parts = [`Erreur Zendou (HTTP ${err.status}${err.code ? `, code ${err.code}` : ''}) : ${err.message}`];
  if (err.status === 403 && /lecture/i.test(err.message) && !err.code) parts.push(READ_HELP);
  if (err.status === 429) {
    const n = Number(err.retryAfter);
    parts.push(
      err.retryAfter !== undefined && Number.isFinite(n)
        ? `Trop de requêtes : réessayez dans ${n} seconde(s).`
        : 'Trop de requêtes : patientez un moment avant de réessayer.',
    );
  }
  if (err.status === 401) parts.push('Vérifiez ZENDOU_API_KEY : la clé est peut-être erronée ou révoquée.');
  if (err.status === 402) parts.push('Rechargez vos crédits depuis le tableau de bord Zendou.');
  return parts.join('\n');
}
