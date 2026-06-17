import { NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/api";
import { reconcileUser } from "@/lib/market-service";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const report = await reconcileUser(url.searchParams.get("userId"));

    return NextResponse.json(report);
  } catch (error) {
    return toErrorResponse(error);
  }
}
