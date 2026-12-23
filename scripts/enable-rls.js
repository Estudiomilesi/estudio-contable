const { PrismaClient } = require('@prisma/client');

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log('DATABASE_URL not set, skipping RLS check.');
    return;
  }
  const prisma = new PrismaClient();
  try {
    const tables = await prisma.$queryRawUnsafe(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public' AND rowsecurity = false;
    `);
    for (const t of tables) {
      const safeName = t.tablename.replace(/"/g, '""');
      await prisma.$executeRawUnsafe(`ALTER TABLE public."${safeName}" ENABLE ROW LEVEL SECURITY;`);
      console.log(`Enabled RLS on public."${safeName}"`);
    }
    if (tables.length === 0) {
      console.log('All public tables already have RLS enabled.');
    }
  } catch (err) {
    console.warn('Skipping automatic RLS enablement:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

main();
