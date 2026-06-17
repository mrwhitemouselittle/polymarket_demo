import { NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/api";
import { cancelBet } from "@/lib/market-service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const bet = await cancelBet(id);

    return NextResponse.json({ bet });
  } catch (error) {
    return toErrorResponse(error);
  }
}
