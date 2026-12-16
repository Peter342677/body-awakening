import { NextResponse } from "next/server";
import { z } from "zod";
import { sendToOwner } from "@/lib/email";

const schema = z.object({ email: z.string().email() });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  }

  const result = await sendToOwner({
    replyTo: parsed.data.email,
    subject: "New newsletter signup",
    text: `New signup: ${parsed.data.email}`,
  });

  if (result === "failed") {
    return NextResponse.json({ error: "Signup could not be sent" }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
