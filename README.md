# @zendou/mcp

Serveur MCP (Model Context Protocol) pour [Zendou](https://zendou.app), le service d'email
transactionnel pour la Guinée. Il permet à votre assistant IA (Claude Desktop, Claude Code,
Cursor, tout client MCP) d'envoyer un email, de consulter votre solde de crédits, de relire le
journal des envois, d'ajouter et de vérifier vos domaines.

Le serveur tourne **sur votre machine**, avec votre clé API Zendou. Il ne fait que traduire les
demandes de l'assistant en appels à l'API publique de Zendou : toutes les règles restent
appliquées par le backend.

## Serveur en ligne

Zendou sert aussi un serveur MCP distant, à `https://api.zendou.app/mcp` (transport Streamable
HTTP, sans état), avec les mêmes 9 outils et les mêmes instructions que ce paquet. Rien à
installer. Deux façons de s'authentifier :

- **OAuth** (aucune clé à copier) : le client découvre le serveur d'autorisation, s'enregistre,
  puis ouvre le navigateur sur la page Zendou `/dashboard/autoriser-connexion` (connexion
  requise, compte confirmé). Vous y voyez le nom de l'application, l'hôte de retour, un
  avertissement si l'application n'est pas vérifiée, et vous cochez Lecture, Gestion des
  domaines ou Envoi (jamais pré-coché). Autoriser crée une clé API à usage MCP nommée « nom de
  l'application (connexion OAuth) », visible et révocable dans « Assistants IA (MCP) » : la
  révoquer coupe la connexion. Chaque nouvelle autorisation crée une nouvelle clé.
- **Clé API dans l'en-tête** `Authorization: Bearer zd_live_...`, pour les clients qui acceptent
  des en-têtes.

**claude.ai (web) et Claude Desktop** : Paramètres, Connecteurs, « Ajouter un connecteur
personnalisé », nom `Zendou`, URL `https://api.zendou.app/mcp`, puis « Connecter » (OAuth). Pas
de clé à coller.

**Claude Code**, avec OAuth (puis, dans une session, `/mcp`, `zendou`, Authenticate) :

```bash
claude mcp add --transport http zendou https://api.zendou.app/mcp
```

**Claude Code**, avec une clé :

```bash
claude mcp add --transport http zendou https://api.zendou.app/mcp --header "Authorization: Bearer zd_live_VOTRE_CLE"
```

**Cursor**, avec une clé :

```json
{
  "mcpServers": {
    "zendou": {
      "url": "https://api.zendou.app/mcp",
      "headers": { "Authorization": "Bearer zd_live_VOTRE_CLE" }
    }
  }
}
```

Le paquet local décrit ci-dessous reste utile pour les clients stdio, ou pour ne rien faire
transiter par un connecteur.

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

1. Connectez-vous au tableau de bord Zendou et ouvrez la page **Assistants IA (MCP)**.
2. Créez une clé dédiée à l'assistant : la page affiche la clé (une seule fois) et la
   **configuration prête à copier** pour votre client (Claude Desktop, Claude Code, Cursor,
   formulaire graphique), clé incluse. Les sections ci-dessous décrivent ces mêmes formats.
3. Les permissions se choisissent à la création et ne peuvent pas être ajoutées ensuite : si
   une case manque, créez une nouvelle clé.

Permissions recommandées :

- **Lecture** : pour commencer. L'assistant peut lire le solde, le journal des envois, les
  domaines et l'historique des crédits.
- **Envoi** : seulement si vous validez chaque envoi avant qu'il parte. Décochée, la clé reçoit
  une erreur 403 (`SEND_NOT_ALLOWED`) sur `send_email`.
- **Gestion des domaines** : si vous voulez que l'assistant ajoute et vérifie des domaines
  (clé valable pour tous les domaines uniquement).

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

### Formulaire graphique (Claude Code dans VS Code, autres clients)

Si votre client propose un formulaire « Add MCP server » :

| Champ | Valeur |
|---|---|
| Name | `zendou` |
| Transport | Local command (stdio) |
| Command | `npx` |
| Arguments (un par ligne) | `-y` puis `@zendou/mcp` |
| Environment variables (une par ligne, sans guillemets) | `ZENDOU_API_KEY=zd_live_VOTRE_CLE` |
| Scope | Local ou User |

Évitez le scope « Project » : il écrit un fichier `.mcp.json` dans le projet, avec votre clé
en clair, qui risque d'être committé. Après l'ajout, ouvrez une nouvelle conversation pour que
les outils soient chargés. Sous Windows, si `npx` ne démarre pas, mettez `cmd` en commande et
`/c`, `npx`, `-y`, `@zendou/mcp` en arguments.

## Outils

| Outil | Rôle | Clé requise |
|---|---|---|
| `send_email` | Envoie un email (`from`, `to`, `subject`, `html`/`text`, `replyTo`, `headers`) | clé avec « Envoi » |
| `get_balance` | Solde de crédits | toute clé active |
| `list_emails` | Journal des envois, avec filtres (`status`, `channel`, `from`, `to`, `q`) et pagination | clé avec lecture |
| `get_email` | Détail et état de livraison d'un email | clé avec lecture |
| `list_domains` | Domaines du compte et leur statut | clé avec lecture |
| `get_domain` | Statut d'un domaine et enregistrements DNS à créer | clé avec lecture |
| `get_credit_history` | Historique des crédits (`page`, `limit`) : achats, envois, remboursements | clé avec lecture |
| `add_domain` | Ajoute un domaine (`name`) et renvoie les enregistrements DNS à copier ; 10 ajouts par heure ; préférez un sous-domaine dédié (ex. `mail.exemple.com`) | clé avec « Gestion des domaines » |
| `verify_domain` | Lance la vérification d'un domaine (`id`) et renvoie son statut | clé avec « Gestion des domaines » |

Les permissions « Envoi », « Lecture » et « Gestion des domaines » se choisissent à la création
de la clé et ne peuvent pas être ajoutées ensuite ; « Gestion des domaines » est réservée aux clés
valables pour tous les domaines. Une clé sans la permission requise reçoit une erreur 403 (code
`SEND_NOT_ALLOWED` pour `send_email`). Le serveur transmet aussi à l'assistant des
instructions d'usage (confirmation avant tout envoi, parcours d'ajout d'un domaine).

Règles de `send_email` : un seul destinataire ; `Nom <adresse>` accepté (nom de 128 caractères
au plus) ; domaine expéditeur vérifié ; `html` ou `text` requis ; `headers` limités à 20, parmi
`List-Unsubscribe`, `List-Unsubscribe-Post` et `X-*` (hors `X-SES-*`), en ASCII imprimable.

Format des enregistrements DNS (`add_domain`, `get_domain`) : un enregistrement par bloc, numérotés
en continu (DKIM d'abord, puis MX, SPF et DMARC). Chaque bloc donne le nom relatif à la zone DNS
supposée (calculée avec la liste publique des suffixes) et le nom complet en texte, puis la valeur
dans son propre bloc de code, facile à copier. Le rôle et la note, quand ils existent, figurent
sous les blocs. Pas de tableau. Exemple :

````text
Enregistrement 4 : MX, priorité 10
Nom (nom complet : bounce.demo.kingreys.fr) :
```
bounce.demo
```
Valeur :
```
feedback-smtp.eu-west-1.amazonses.com
```
Rôle : MX
````

Aucun outil ne supprime de domaine : la suppression reste dans le tableau de bord. Le serveur ne
peut ni créer ni supprimer une clé ou un identifiant SMTP, ni recharger des crédits.

## Sécurité

- **La clé reste sur votre machine.** Elle est lue dans l'environnement du processus, envoyée
  uniquement à l'API Zendou, et n'apparaît jamais dans les journaux, les erreurs ou les réponses
  d'outils.
- **Injection d'instructions.** Un assistant lit des contenus que vous ne maîtrisez pas (emails,
  pages web, fichiers) et un texte malveillant peut tenter de lui faire envoyer un email ou
  ajouter un domaine. Ne cochez « Envoi » que si vous validez chaque envoi, vérifiez le
  destinataire et le contenu avant d'accepter l'appel de l'outil, et préférez une clé en lecture
  seule tant que vous n'avez pas besoin d'envoyer. Les instructions du serveur demandent déjà à
  l'assistant de confirmer avant d'envoyer, mais seule la permission de la clé est une garantie.
- **La lecture est facultative.** Elle se décide clé par clé : décochée par défaut pour une clé
  API classique, cochée par défaut depuis la page « Assistants IA (MCP) ». Une clé qui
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
