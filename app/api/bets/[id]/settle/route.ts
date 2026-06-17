import { NextResponse } from "next/server";
import { readJsonObject, toErrorResponse } from "@/lib/api";
import { settleBet } from "@/lib/market-service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await readJsonObject(request);
    const bet = await settleBet(id, body.result);

    return NextResponse.json({ bet });
  } catch (error) {
    return toErrorResponse(error);
  }
}
