import path from 'path';

/** Runtime Prisma URL. The override is used by isolated workflow tests. */
export function getDatabaseUrl(): string {
  if (process.env.YOS_DATABASE_URL) return process.env.YOS_DATABASE_URL;
  const databasePath = path.resolve(process.cwd(), 'prisma', 'yos_dev.db').replace(/\\/g, '/');
  return `file:${databasePath}`;
}
