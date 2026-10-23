export const DEFAULT_API_URL = 'https://api.zendou.app';
export const DEFAULT_TIMEOUT_MS = 20_000;
/** Taille maximale d'une réponse de l'API lue en mémoire. */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

export interface ClientOptions {
  apiKey: string | undefined;
  apiUrl?: string | undefined;
  userAgent: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Erreur renvoyée à l'assistant : le message ne contient jamais la clé. */
export class ZendouError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'ZendouError';
  }
}

/** Normalise l'URL de base : sans slash final et sans suffixe /v1. */
export function normalizeApiUrl(raw: string | undefined): string {
  let url = (raw ?? '').trim() || DEFAULT_API_URL;
  url = url.replace(/\/+$/, '');
  url = url.replace(/\/v1$/, '');
  return url;
}

/**
 * Vérifie l'adresse de l'API. Renvoie un message d'erreur français si elle est
 * inutilisable (sans schéma, ni http ni https, ou http hors localhost).
 */
export function checkApiUrl(baseUrl: string): string | undefined {
  const hint = 'Vérifiez la variable ZENDOU_API_URL.';
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return `L'adresse de l'API Zendou (« ${baseUrl} ») n'est pas valide : elle doit commencer par https://. ${hint}`;
  }
  if (parsed.protocol === 'https:') return undefined;
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return undefined;
    return `L'adresse de l'API Zendou (${baseUrl}) utilise http:// : votre clé API serait envoyée en clair. Seul https:// est accepté, sauf pour localhost et 127.0.0.1. ${hint}`;
  }
  return `L'adresse de l'API Zendou (« ${baseUrl} ») n'est pas valide : elle doit commencer par https://. ${hint}`;
}

export class ZendouClient {
  readonly baseUrl: string;
  private readonly urlError: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClientOptions) {
    this.apiKey = options.apiKey?.trim() || undefined;
    this.baseUrl = normalizeApiUrl(options.apiUrl);
    this.urlError = checkApiUrl(this.baseUrl);
    this.userAgent = options.userAgent;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get hasKey(): boolean {
    return this.apiKey !== undefined;
  }

  /** Retire toute occurrence de la clé d'un texte. */
  redact(text: string): string {
    return this.apiKey ? text.split(this.apiKey).join('[clé masquée]') : text;
  }

  async request<T>(
    method: 'GET' | 'POST',
    path: string,
    options: { query?: Record<string, string | number | undefined>; body?: unknown } = {},
  ): Promise<T> {
    if (!this.apiKey) {
      throw new ZendouError(MISSING_KEY_MESSAGE);
    }
    if (this.urlError) {
      throw new ZendouError(this.redact(this.urlError));
    }
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(options.query ?? {})) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      'User-Agent': this.userAgent,
      Accept: 'application/json',
    };
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
      redirect: 'error',
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, init);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new ZendouError(
          `L'API Zendou n'a pas répondu en ${Math.round(this.timeoutMs / 1000)} secondes (${this.baseUrl}). Réessayez dans un instant.`,
        );
      }
      throw new ZendouError(
        this.redact(
          `Impossible de joindre l'API Zendou (${this.baseUrl}). Vérifiez votre connexion et la variable ZENDOU_API_URL.`,
        ),
      );
    }

    const tooBig = () =>
      new ZendouError(
        `La réponse de l'API Zendou dépasse ${MAX_RESPONSE_BYTES / (1024 * 1024)} Mo : elle est refusée. Vérifiez la variable ZENDOU_API_URL.`,
        response.status,
      );
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
      void response.body?.cancel().catch(() => undefined);
      throw tooBig();
    }
    let raw: string;
    try {
      raw = await readLimited(response, tooBig);
    } catch (err) {
      if (err instanceof ZendouError) throw err;
      throw new ZendouError(
        `Lecture de la réponse de l'API Zendou interrompue (${this.baseUrl}). Réessayez dans un instant.`,
      );
    }
    let data: unknown;
    try {
      data = raw ? JSON.parse(raw) : undefined;
    } catch {
      data = undefined;
    }

    if (!response.ok) {
      throw this.toError(response, data);
    }
    if (data === undefined) {
      throw new ZendouError(
        `Réponse inattendue de l'API Zendou (HTTP ${response.status}) : le corps n'est pas du JSON.`,
        response.status,
      );
    }
    return data as T;
  }

  private toError(response: Response, data: unknown): ZendouError {
    const body = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const rawMessage = typeof body.message === 'string' ? body.message : undefined;
    const errors = Array.isArray(body.errors)
      ? body.errors.filter((e): e is string => typeof e === 'string')
      : [];
    let message = rawMessage ?? errors[0] ?? `Erreur HTTP ${response.status}.`;
    // Le backend garantit message === errors.join(' ') : on n'ajoute que ce que message ne contient pas.
    const extra = errors.filter((e) => !message.includes(e));
    if (extra.length > 0) message += ` (${extra.join(' ; ')})`;
    const code = typeof body.code === 'string' ? body.code : undefined;
    const retryAfter = response.headers.get('retry-after') ?? undefined;
    return new ZendouError(this.redact(message), response.status, code, retryAfter);
  }
}

/** Lit le corps en flux et s'arrête dès que le plafond est dépassé. */
async function readLimited(response: Response, tooBig: () => ZendouError): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw tooBig();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export const MISSING_KEY_MESSAGE =
  "La clé API Zendou n'est pas configurée. Créez une clé dans le tableau de bord Zendou (Clés API), " +
  'puis renseignez-la dans la variable d\'environnement ZENDOU_API_KEY de la configuration MCP de votre assistant ' +
  '(bloc "env" du serveur zendou), et redémarrez l\'assistant. Pour lire le journal et les domaines, ' +
  'cochez « Autoriser la lecture » à la création de la clé.';
