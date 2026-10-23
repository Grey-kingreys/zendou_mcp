# @zendou/mcp

Serveur MCP (Model Context Protocol) pour [Zendou](https://zendou.app), le service d'email
transactionnel pour la Guinée. Il permet à votre assistant IA (Claude Desktop, Claude Code,
Cursor, tout client MCP) d'envoyer un email, de consulter votre solde de crédits, de relire le
journal des envois et de vérifier l'état de vos domaines.

Le serveur tourne **sur votre machine**, avec votre clé API Zendou. Il ne fait que traduire les
demandes de l'assistant en appels à l'API publique de Zendou : toutes les règles restent
appliquées par le backend.

## Installation

Aucune installation n'est nécessaire : le client MCP lance le serveur avec `npx`.
Prérequis : Node.js 18 ou plus.

```bash
npx -y @zendou/mcp
```

Le serveur parle MCP sur l'entrée et la sortie standard : lancé à la main, il attend simplement
des messages. Ses journaux sont écrits sur la sortie d'erreur.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `ZENDOU_API_KEY` | Votre clé API Zendou (`zd_live_...`). Sans elle, le serveur démarre, mais chaque outil répond par une erreur qui explique comment la configurer. |
| `ZENDOU_API_URL` | Adresse de l'API, facultative. Par défaut `https://api.zendou.app` (sans `/v1`, un slash final est toléré). |

## Créer une clé API

1. Connectez-vous au tableau de bord Zendou, menu **Clés API**.
2. Créez une clé. Pour que l'assistant puisse lire le journal des envois et les domaines,
   cochez **Autoriser la lecture**. Sans cette case, la clé ne permet que d'envoyer des emails
   et de lire le solde.
3. Copiez la clé : elle n'est affichée qu'une fois.

La permission de lecture se choisit à la création et ne peut pas être ajoutée ensuite : si
vous avez oublié la case, créez une nouvelle clé.

## Configuration des clients

Formats vérifiés le 23/10/2026 aux documentations officielles. Remplacez `zd_live_VOTRE_CLE`
par votre clé.

### Claude Desktop

Dans le menu **Claude** de la barre de menus du système (pas dans les réglages de la fenêtre),
choisissez **Settings...**, onglet **Developer**, puis le bouton **Edit Config**. Le fichier
`claude_desktop_config.json` se trouve à :

- macOS : `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows : `%APPDATA%\Claude\claude_desktop_config.json`

Ajoutez :

```json
{
  "mcpServers": {
    "zendou": {
      "command": "npx",
      "args": ["-y", "@zendou/mcp"],
      "env": { "ZENDOU_API_KEY": "zd_live_VOTRE_CLE" }
    }
  }
}
```

Quittez complètement Claude Desktop, puis relancez-le. En cas de souci, consultez les journaux
`mcp*.log` dans `~/Library/Logs/Claude` (macOS) ou `%APPDATA%\Claude\logs` (Windows).

### Claude Code

```bash
claude mcp add --env ZENDOU_API_KEY=zd_live_VOTRE_CLE --transport stdio zendou -- npx -y @zendou/mcp
```

Les options de Claude Code viennent avant le nom du serveur, et `--` sépare la commande du
serveur. Si une autre option suit `--env`, elle sépare `--env` du nom.

Pour partager la configuration d'un projet, un fichier `.mcp.json` à la racine, au même format
`mcpServers` (une entrée sans `type` est lue comme stdio). Il accepte `${VAR}` et
`${VAR:-defaut}` dans `command`, `args` et `env` : la clé est lue dans votre environnement, ne
la committez pas.

```json
{
  "mcpServers": {
    "zendou": {
      "command": "npx",
      "args": ["-y", "@zendou/mcp"],
      "env": { "ZENDOU_API_KEY": "${ZENDOU_API_KEY}" }
    }
  }
}
```

### Cursor

Fichier `.cursor/mcp.json` (dans le projet) ou `~/.cursor/mcp.json` (global), avec
l'interpolation `${env:NOM}` :

```json
{
  "mcpServers": {
    "zendou": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@zendou/mcp"],
      "env": { "ZENDOU_API_KEY": "${env:ZENDOU_API_KEY}" }
    }
  }
}
```

## Outils

| Outil | Rôle | Clé requise |
|---|---|---|
| `send_email` | Envoie un email (`from`, `to`, `subject`, `html`/`text`, `replyTo`, `headers`) | toute clé active |
| `get_balance` | Solde de crédits | toute clé active |
| `list_emails` | Journal des envois, avec filtres (`status`, `channel`, `from`, `to`, `q`) et pagination | clé avec lecture |
| `get_email` | Détail et état de livraison d'un email | clé avec lecture |
| `list_domains` | Domaines du compte et leur statut | clé avec lecture |
| `get_domain` | Statut d'un domaine et enregistrements DNS à créer | clé avec lecture |

Règles de `send_email` : un seul destinataire ; `Nom <adresse>` accepté (nom de 128 caractères
au plus) ; domaine expéditeur vérifié ; `html` ou `text` requis ; `headers` limités à 20, parmi
`List-Unsubscribe`, `List-Unsubscribe-Post` et `X-*` (hors `X-SES-*`), en ASCII imprimable.

Le serveur n'écrit rien d'autre que l'envoi : il ne peut ni créer ni supprimer un domaine, une
clé ou un identifiant SMTP, ni recharger des crédits.

## Sécurité

- **La clé reste sur votre machine.** Elle est lue dans l'environnement du processus, envoyée
  uniquement à l'API Zendou, et n'apparaît jamais dans les journaux, les erreurs ou les réponses
  d'outils.
- **La lecture est facultative.** Elle se décide clé par clé, décochée par défaut. Une clé qui
  fuit avec la lecture expose les destinataires et les sujets de vos emails : n'activez la
  lecture que si vous en avez besoin, et préférez une clé dédiée à l'assistant.
- **Portée par domaine.** Une clé limitée à certains domaines ne peut envoyer, ni lire, que
  pour ces domaines ; le reste répond comme s'il n'existait pas.
- **`ZENDOU_API_URL` reçoit votre clé.** Ne la renseignez que pour l'API Zendou, en `https://`.
  Le serveur refuse `http://` sauf pour `localhost` et `127.0.0.1` (développement), n'accepte
  pas les redirections et plafonne les réponses lues à 5 Mo.
- Ne committez jamais une clé. En cas de doute, révoquez-la depuis le tableau de bord.

## Développement

```bash
npm install
npm run build       # compile vers dist/
npm run typecheck
npm run lint        # tsc + vérifications maison (scripts/lint.mjs)
npm test            # build puis tests (node:test via tsx), dont un test stdio du binaire
```

## Licence

MIT, voir [LICENSE](LICENSE).
