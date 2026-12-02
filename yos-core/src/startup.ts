import { execSync } from 'child_process';
import { existsSync } from 'fs';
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
        execSync('npx prisma db seed', { 
          stdio: 'inherit',
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_URL: getDatabaseUrl() }
        });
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
