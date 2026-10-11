import { NextResponse } from "next/server";
import { cleanupCompletedHistory } from "@/lib/retention";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await cleanupCompletedHistory();
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ ok: false }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
