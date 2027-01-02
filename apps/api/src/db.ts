import { PrismaPg } from '@prisma/adapter-pg';
import { type Prisma, PrismaClient } from './generated/prisma/client.ts';

export type Db = PrismaClient;
/** The client inside a transaction. Code that takes one never commits on its own. */
export type Tx = Prisma.TransactionClient;

export const createDb = (databaseUrl: string): Db => new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
