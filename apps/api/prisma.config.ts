import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // generate and a diff between files need no database, so only the commands that connect need DATABASE_URL.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
