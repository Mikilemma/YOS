import { execFileSync } from 'child_process';
import { closeSync, existsSync, mkdirSync, openSync, mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'fs';
import path from 'path';
import os from 'os';
import {ensureFunctionalCatalog} from './functional-catalog';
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
    const directory=mkdtempSync(path.join(os.tmpdir(),'yos-schema-'));
    const schema=path.join(directory,'schema.prisma');
    try {
      const template=readFileSync(path.resolve('prisma/schema.prisma'),'utf8');
      writeFileSync(schema,template.replace(/url\s*=\s*"file:\.\/yos_dev\.db"/,'url = env("DATABASE_URL")'));
      execFileSync(process.execPath,[require.resolve('prisma/build/index.js'),'db','push','--schema',schema,'--skip-generate'],{stdio:'inherit',env:{...process.env,DATABASE_URL:dbUrl}});
    } finally {
      if(existsSync(schema))unlinkSync(schema);
      rmdirSync(directory);
    }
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
      await ensureFunctionalCatalog(prisma);
    } finally {
      await prisma.$disconnect();
    }

    console.log('[STARTUP] Database initialization complete');
  } catch (error) {
    console.error('[STARTUP] Database initialization failed:', error);
    process.exit(1);
  }
}
