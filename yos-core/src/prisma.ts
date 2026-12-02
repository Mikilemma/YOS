import { PrismaClient } from '@prisma/client';
import { getDatabaseUrl } from './database-url';

const prisma = new PrismaClient({
  log: ['error', 'warn'],
  datasourceUrl: getDatabaseUrl(),
});

export default prisma;
