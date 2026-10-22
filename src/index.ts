#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ZendouClient } from './client.js';
import { createServer, VERSION } from './server.js';

async function main(): Promise<void> {
  const client = new ZendouClient({
    apiKey: process.env.ZENDOU_API_KEY,
    apiUrl: process.env.ZENDOU_API_URL,
    userAgent: `zendou-mcp/${VERSION}`,
  });
  if (!client.hasKey) {
    console.error('[zendou-mcp] ZENDOU_API_KEY absente : les outils renverront une erreur de configuration.');
  }
  await createServer(client).connect(new StdioServerTransport());
  console.error(`[zendou-mcp] démarré (v${VERSION}, API ${client.baseUrl}).`);
}

main().catch((err: unknown) => {
  console.error('[zendou-mcp] arrêt sur erreur :', err instanceof Error ? err.message : 'inconnue');
  process.exit(1);
});
