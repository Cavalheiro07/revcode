import { PrismaClient } from '@prisma/client';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { systemClock } from './lib/clock.js';
import { createIaClient } from './lib/ia.js';
import { MemoryPreferencesStore, MongoPreferencesStore, type PreferencesStore } from './lib/preferences.js';

const config = loadConfig();
const prisma = new PrismaClient();
let preferences: PreferencesStore;
if (config.MONGO_URL) {
  preferences = await MongoPreferencesStore.connect(config.MONGO_URL, config.MONGO_DB);
} else {
  console.warn('MONGO_URL não definido: tema e plano premium ficam só em memória e somem ao reiniciar a API.');
  preferences = new MemoryPreferencesStore();
}
const app = await buildApp({ config, prisma, clock: systemClock, preferences, ia: createIaClient(config) });

const shutdown = async () => {
  await app.close();
  await preferences.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.error(err);
  await preferences.close();
  await prisma.$disconnect();
  process.exit(1);
}
