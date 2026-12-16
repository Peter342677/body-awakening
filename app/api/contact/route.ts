import { NextResponse } from "next/server";
import { z } from "zod";
import { sendToOwner } from "@/lib/email";

const schema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  subject: z.string().min(1),
  message: z.string().min(1),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message" }, { status: 400 });
  }

  const { name, email, subject, message } = parsed.data;
  const result = await sendToOwner({
    replyTo: email,
    subject: `[Contact] ${subject}`,
    text: `From: ${name} <${email}>\n\n${message}`,
  });

  if (result === "not-configured") {
    console.log("Contact form submission (RESEND_API_KEY not set):", parsed.data);
  } else if (result === "failed") {
    // Tell the visitor, so they don't walk away thinking Jason has their message.
    return NextResponse.json({ error: "Message could not be sent" }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
