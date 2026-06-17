import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "file:./prisma/dev.db";
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

const seedUsers = [
  { id: 1, username: "alice", balance: 1000 },
  { id: 2, username: "bob", balance: 1000 },
  { id: 3, username: "carol", balance: 500 },
];

async function main() {
  for (const user of seedUsers) {
    await prisma.user.upsert({
      where: { id: user.id },
      update: {
        username: user.username,
        balance: user.balance,
      },
      create: user,
    });

    await prisma.ledgerEntry.upsert({
      where: { idempotencyKey: `seed:user:${user.id}` },
      update: {
        userId: user.id,
        amount: user.balance,
        description: "Initial seeded balance",
      },
      create: {
        userId: user.id,
        type: "DEPOSIT",
        amount: user.balance,
        idempotencyKey: `seed:user:${user.id}`,
        description: "Initial seeded balance",
      },
    });
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
