import type { BetResult, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  ConflictError,
  InsufficientFundsError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

type TransactionClient = Prisma.TransactionClient;

type DepositInput = {
  amount: unknown;
};

type BetInput = {
  userId: unknown;
  gameId: unknown;
  amount: unknown;
};

type LedgerInput = {
  userId: number;
  betId?: number;
  type: "DEPOSIT" | "BET_DEBIT" | "BET_CREDIT" | "BET_REFUND";
  amount: number;
  idempotencyKey?: string;
  description?: string;
};

const WIN_PAYOUT_MULTIPLIER = 2;

function parsePositiveAmount(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value <= 0
  ) {
    throw new ValidationError("amount must be a positive integer");
  }

  return value;
}

function parsePositiveId(value: unknown, fieldName: string) {
  const numberValue =
    typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : value;

  if (
    typeof numberValue !== "number" ||
    !Number.isInteger(numberValue) ||
    numberValue <= 0
  ) {
    throw new ValidationError(`${fieldName} must be a positive integer`);
  }

  return numberValue;
}

function parseGameId(value: unknown) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError("gameId must be a non-empty string");
  }

  return value.trim();
}

function requireIdempotencyKey(value: string | null) {
  if (!value || value.trim() === "") {
    throw new ValidationError("Idempotency-Key header is required");
  }

  return value.trim();
}

function assertSettlementResult(value: unknown): BetResult {
  if (value !== "WIN" && value !== "LOSE") {
    throw new ValidationError('result must be "WIN" or "LOSE"');
  }

  return value;
}

async function appendLedger(tx: TransactionClient, input: LedgerInput) {
  if (input.amount < 0) {
    const updated = await tx.user.updateMany({
      where: {
        id: input.userId,
        balance: {
          gte: Math.abs(input.amount),
        },
      },
      data: {
        balance: {
          increment: input.amount,
        },
      },
    });

    if (updated.count !== 1) {
      throw new InsufficientFundsError();
    }
  } else {
    await tx.user.update({
      where: { id: input.userId },
      data: {
        balance: {
          increment: input.amount,
        },
      },
    });
  }

  return tx.ledgerEntry.create({
    data: {
      userId: input.userId,
      betId: input.betId,
      type: input.type,
      amount: input.amount,
      idempotencyKey: input.idempotencyKey,
      description: input.description,
    },
  });
}

export async function deposit(
  userIdInput: unknown,
  input: DepositInput,
  idempotencyKeyHeader: string | null,
  client: PrismaClient = prisma,
) {
  const userId = parsePositiveId(userIdInput, "userId");
  const amount = parsePositiveAmount(input.amount);
  const idempotencyKey = requireIdempotencyKey(idempotencyKeyHeader);

  return client.$transaction(async (tx) => {
    const existing = await tx.ledgerEntry.findUnique({
      where: { idempotencyKey },
    });

    if (existing) {
      if (
        existing.type !== "DEPOSIT" ||
        existing.userId !== userId ||
        existing.amount !== amount
      ) {
        throw new ConflictError(
          "Idempotency-Key was already used with different deposit data",
        );
      }

      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new NotFoundError("User not found");
      }

      return { user, ledger: existing, idempotent: true };
    }

    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundError("User not found");
    }

    const ledger = await appendLedger(tx, {
      userId,
      type: "DEPOSIT",
      amount,
      idempotencyKey,
      description: "User deposit",
    });

    const updatedUser = await tx.user.findUniqueOrThrow({
      where: { id: userId },
    });

    return { user: updatedUser, ledger, idempotent: false };
  });
}

export async function placeBet(
  input: BetInput,
  idempotencyKeyHeader: string | null,
  client: PrismaClient = prisma,
) {
  const userId = parsePositiveId(input.userId, "userId");
  const gameId = parseGameId(input.gameId);
  const amount = parsePositiveAmount(input.amount);
  const idempotencyKey = requireIdempotencyKey(idempotencyKeyHeader);

  return client.$transaction(async (tx) => {
    const existingBet = await tx.bet.findUnique({
      where: { idempotencyKey },
      include: { user: true, ledgers: true },
    });

    if (existingBet) {
      if (
        existingBet.userId !== userId ||
        existingBet.gameId !== gameId ||
        existingBet.amount !== amount
      ) {
        throw new ConflictError(
          "Idempotency-Key was already used with different bet data",
        );
      }

      return { bet: existingBet, idempotent: true };
    }

    const existingLedger = await tx.ledgerEntry.findUnique({
      where: { idempotencyKey },
    });

    if (existingLedger) {
      throw new ConflictError("Idempotency-Key was already used");
    }

    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundError("User not found");
    }

    const bet = await tx.bet.create({
      data: {
        userId,
        gameId,
        amount,
        idempotencyKey,
      },
    });

    await appendLedger(tx, {
      userId,
      betId: bet.id,
      type: "BET_DEBIT",
      amount: -amount,
      idempotencyKey,
      description: `Bet placed for ${gameId}`,
    });

    const createdBet = await tx.bet.findUniqueOrThrow({
      where: { id: bet.id },
      include: { user: true, ledgers: true },
    });

    return { bet: createdBet, idempotent: false };
  });
}

export async function settleBet(
  betIdInput: unknown,
  resultInput: unknown,
  client: PrismaClient = prisma,
) {
  const betId = parsePositiveId(betIdInput, "betId");
  const result = assertSettlementResult(resultInput);

  return client.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({ where: { id: betId } });
    if (!bet) {
      throw new NotFoundError("Bet not found");
    }

    if (bet.status !== "PLACED") {
      throw new ConflictError("Only PLACED bets can be settled");
    }

    const payout = result === "WIN" ? bet.amount * WIN_PAYOUT_MULTIPLIER : 0;
    const updated = await tx.bet.updateMany({
      where: { id: betId, status: "PLACED" },
      data: {
        status: "SETTLED",
        result,
        payout,
        settledAt: new Date(),
      },
    });

    if (updated.count !== 1) {
      throw new ConflictError("Bet is already terminal");
    }

    if (payout > 0) {
      await appendLedger(tx, {
        userId: bet.userId,
        betId: bet.id,
        type: "BET_CREDIT",
        amount: payout,
        description: "Winning settlement payout",
      });
    }

    return tx.bet.findUniqueOrThrow({
      where: { id: betId },
      include: { user: true, ledgers: true },
    });
  });
}

export async function cancelBet(
  betIdInput: unknown,
  client: PrismaClient = prisma,
) {
  const betId = parsePositiveId(betIdInput, "betId");

  return client.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({ where: { id: betId } });
    if (!bet) {
      throw new NotFoundError("Bet not found");
    }

    if (bet.status !== "PLACED") {
      throw new ConflictError("Only PLACED bets can be cancelled");
    }

    const updated = await tx.bet.updateMany({
      where: { id: betId, status: "PLACED" },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
    });

    if (updated.count !== 1) {
      throw new ConflictError("Bet is already terminal");
    }

    await appendLedger(tx, {
      userId: bet.userId,
      betId: bet.id,
      type: "BET_REFUND",
      amount: bet.amount,
      description: "Cancelled bet refund",
    });

    return tx.bet.findUniqueOrThrow({
      where: { id: betId },
      include: { user: true, ledgers: true },
    });
  });
}

export async function reconcileUser(
  userIdInput: unknown,
  client: PrismaClient = prisma,
) {
  const userId = parsePositiveId(userIdInput, "userId");
  const user = await client.user.findUnique({ where: { id: userId } });

  if (!user) {
    throw new NotFoundError("User not found");
  }

  const ledgerSum = await client.ledgerEntry.aggregate({
    where: { userId },
    _sum: { amount: true },
  });

  const bets = await client.bet.findMany({
    where: { userId },
    include: { ledgers: true },
    orderBy: { id: "asc" },
  });

  const betStatusCounts = {
    PLACED: 0,
    SETTLED: 0,
    CANCELLED: 0,
  };

  const missingDebitBetIds: number[] = [];
  const duplicateSettlementBetIds: number[] = [];
  const missingRefundBetIds: number[] = [];
  const unexpectedCreditBetIds: number[] = [];

  for (const bet of bets) {
    betStatusCounts[bet.status] += 1;

    const debitCount = bet.ledgers.filter(
      (ledger) =>
        ledger.type === "BET_DEBIT" && ledger.amount === -bet.amount,
    ).length;
    const creditCount = bet.ledgers.filter(
      (ledger) => ledger.type === "BET_CREDIT",
    ).length;
    const refundCount = bet.ledgers.filter(
      (ledger) =>
        ledger.type === "BET_REFUND" && ledger.amount === bet.amount,
    ).length;

    if (debitCount !== 1) {
      missingDebitBetIds.push(bet.id);
    }

    if (creditCount > 1) {
      duplicateSettlementBetIds.push(bet.id);
    }

    if (bet.status === "CANCELLED" && refundCount !== 1) {
      missingRefundBetIds.push(bet.id);
    }

    if (bet.result === "LOSE" && creditCount > 0) {
      unexpectedCreditBetIds.push(bet.id);
    }
  }

  const computedBalance = ledgerSum._sum.amount ?? 0;
  const anomalies = {
    missingDebitBetIds,
    duplicateSettlementBetIds,
    missingRefundBetIds,
    unexpectedCreditBetIds,
  };
  const hasAnomalies = Object.values(anomalies).some(
    (items) => items.length > 0,
  );

  return {
    userId,
    recordedBalance: user.balance,
    computedBalance,
    isConsistent: user.balance === computedBalance && !hasAnomalies,
    betStatusCounts,
    anomalies,
  };
}
