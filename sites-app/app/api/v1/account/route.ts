import { accountUserFromRequest, readAccount } from "@/lib/server/account-settings";

const responseHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const user = accountUserFromRequest(request);
  if (!user) return Response.json({ detail: "Sign in to view your account." }, { status: 401, headers: responseHeaders });
  try {
    return Response.json(await readAccount(user), { headers: responseHeaders });
  } catch {
    return Response.json({ detail: "Account settings are temporarily unavailable." }, { status: 503, headers: responseHeaders });
  }
}
