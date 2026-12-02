import { execFileSync, execSync } from 'child_process';
import { closeSync, existsSync, mkdirSync, openSync } from 'fs';
import path from 'path';
import { getDatabaseUrl } from './database-url';

export async function initializeDatabase() {
  try {
    const dbUrl = getDatabaseUrl();
    const isFile = dbUrl.startsWith('file:');
    
    if (isFile) {
      const dbPath = dbUrl.replace('file:', '').replace(/\?.*/, '');
      const dbExists = existsSync(dbPath);
      
      console.log(`[STARTUP] Database path: ${dbPath}`);
      console.log(`[STARTUP] Database exists: ${dbExists}`);
      
      if (!dbExists) {
        console.log('[STARTUP] Creating new SQLite database...');
        mkdirSync(path.dirname(dbPath), { recursive: true });
        closeSync(openSync(dbPath, 'a'));
      }
    }

    // Push schema
    console.log('[STARTUP] Pushing Prisma schema...');
    execSync('npx prisma db push --skip-generate', { 
      stdio: 'inherit',
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: getDatabaseUrl() }
    });
    console.log('[STARTUP] Schema pushed successfully');

    // Check if admin user exists
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: getDatabaseUrl() });
    
    try {
      const adminExists = await prisma.user.findUnique({
        where: { username: 'admin' }
      });

      if (!adminExists) {
        console.log('[STARTUP] Seeding demo data...');
        // The Docker runner contains the compiled seeds and no tsconfig or src tree.
        for (const seed of ['seed', 'seed_permissions']) {
          const args = __filename.endsWith('.js')
            ? [path.resolve(__dirname, '../prisma', seed + '.js')]
            : ['-r', 'ts-node/register', path.resolve('prisma', seed + '.ts')];
          execFileSync(process.execPath, args, {
            stdio: 'inherit',
            env: { ...process.env, DATABASE_URL: dbUrl, YOS_DATABASE_URL: dbUrl },
          });
        }
        console.log('[STARTUP] Demo data seeded successfully');
      } else {
        console.log('[STARTUP] Admin user already exists, skipping seed');
      }
    } finally {
      await prisma.$disconnect();
    }

    console.log('[STARTUP] Database initialization complete');
  } catch (error) {
    console.error('[STARTUP] Database initialization failed:', error);
    process.exit(1);
  }
}
