import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  deposit,
  placeBet,
  reconcileUser,
  settleBet,
} from "@/lib/market-service";

const seedUsers = [
  { id: 1, username: "alice", balance: 1000 },
  { id: 2, username: "bob", balance: 1000 },
  { id: 3, username: "carol", balance: 500 },
];

async function resetDatabase() {
  await prisma.ledgerEntry.deleteMany();
  await prisma.bet.deleteMany();
  await prisma.user.deleteMany();

  for (const user of seedUsers) {
    await prisma.user.create({ data: user });
    await prisma.ledgerEntry.create({
      data: {
        userId: user.id,
        type: "DEPOSIT",
        amount: user.balance,
        idempotencyKey: `seed:user:${user.id}`,
        description: "Initial seeded balance",
      },
    });
  }
}

describe("prediction market service", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("increases balance after a successful deposit", async () => {
    const result = await deposit(1, { amount: 250 }, "deposit-1");

    expect(result.user.balance).toBe(1250);
    await expect(reconcileUser(1)).resolves.toMatchObject({
      recordedBalance: 1250,
      computedBalance: 1250,
      isConsistent: true,
    });
  });

  it("applies a repeated deposit idempotency key only once", async () => {
    await deposit(1, { amount: 100 }, "deposit-repeat");
    const replay = await deposit(1, { amount: 100 }, "deposit-repeat");

    const user = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });
    const depositLedgers = await prisma.ledgerEntry.findMany({
      where: { idempotencyKey: "deposit-repeat" },
    });

    expect(replay.idempotent).toBe(true);
    expect(user.balance).toBe(1100);
    expect(depositLedgers).toHaveLength(1);
  });

  it("rejects a repeated deposit key with a different amount", async () => {
    await deposit(1, { amount: 100 }, "deposit-conflict");

    await expect(
      deposit(1, { amount: 200 }, "deposit-conflict"),
    ).rejects.toMatchObject({
      status: 409,
      code: "CONFLICT",
    });
  });

  it("fails a bet when the user has insufficient balance", async () => {
    await expect(
      placeBet(
        { userId: 3, gameId: "nba-finals", amount: 600 },
        "bet-too-large",
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: "INSUFFICIENT_FUNDS",
    });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: 3 } });
    expect(user.balance).toBe(500);
  });

  it("applies a repeated bet idempotency key only once", async () => {
    const first = await placeBet(
      { userId: 1, gameId: "election-2028", amount: 100 },
      "bet-repeat",
    );
    const replay = await placeBet(
      { userId: 1, gameId: "election-2028", amount: 100 },
      "bet-repeat",
    );

    const user = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });
    const bets = await prisma.bet.findMany({
      where: { idempotencyKey: "bet-repeat" },
    });
    const debitLedgers = await prisma.ledgerEntry.findMany({
      where: { idempotencyKey: "bet-repeat", type: "BET_DEBIT" },
    });

    expect(first.bet.id).toBe(replay.bet.id);
    expect(replay.idempotent).toBe(true);
    expect(user.balance).toBe(900);
    expect(bets).toHaveLength(1);
    expect(debitLedgers).toHaveLength(1);
  });

  it("credits the balance correctly when a bet settles as WIN", async () => {
    const placed = await placeBet(
      { userId: 1, gameId: "btc-100k", amount: 100 },
      "bet-win",
    );

    const settled = await settleBet(placed.bet.id, "WIN");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: 1 } });

    expect(settled.status).toBe("SETTLED");
    expect(settled.result).toBe("WIN");
    expect(settled.payout).toBe(200);
    expect(user.balance).toBe(1100);
  });

  it("does not allow an already settled bet to be settled again", async () => {
    const placed = await placeBet(
      { userId: 1, gameId: "weather-nyc", amount: 100 },
      "bet-terminal",
    );

    await settleBet(placed.bet.id, "LOSE");

    await expect(settleBet(placed.bet.id, "WIN")).rejects.toMatchObject({
      status: 409,
      code: "CONFLICT",
    });
  });
});
