import { NextResponse } from "next/server";
import { readJsonObject, toErrorResponse } from "@/lib/api";
import { placeBet } from "@/lib/market-service";

export async function POST(request: Request) {
  try {
    const body = await readJsonObject(request);
    const result = await placeBet(
      {
        userId: body.userId,
        gameId: body.gameId,
        amount: body.amount,
      },
      request.headers.get("Idempotency-Key"),
    );

    return NextResponse.json(result, {
      status: result.idempotent ? 200 : 201,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
