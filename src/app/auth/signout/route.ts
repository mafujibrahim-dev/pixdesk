import { NextResponse, type NextRequest } from "next/server";
import { signOutHere } from "@/server/auth";

/** POST only, so a link or prefetch can't sign you out. */
export async function POST(request: NextRequest) {
  await signOutHere();
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
