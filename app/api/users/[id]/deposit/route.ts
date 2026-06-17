import { NextResponse } from "next/server";
import { readJsonObject, toErrorResponse } from "@/lib/api";
import { deposit } from "@/lib/market-service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await readJsonObject(request);
    const result = await deposit(
      id,
      { amount: body.amount },
      request.headers.get("Idempotency-Key"),
    );

    return NextResponse.json(result, {
      status: result.idempotent ? 200 : 201,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
