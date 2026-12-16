import { SITE_PHONE } from "@/lib/seo";

// Booking alerts, contact messages and newsletter signups all land here.
const OWNER_EMAIL = process.env.CONTACT_TO_EMAIL || "thehumancompass1331@gmail.com";

// Resend only sends from bookings@ once the domain is verified there. Until then it
// answers 403, and we fall back to its shared sender, which can deliver to the
// Resend account owner's own address (so owner alerts work, client emails don't).
const SENDERS = [
  process.env.EMAIL_FROM || "Body Awakening <bookings@bodyawakeningmassage.com>",
  "Body Awakening <onboarding@resend.dev>",
];

export type SendResult = "sent" | "not-configured" | "failed";

type Message = {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  idempotencyKey?: string;
};

export async function sendEmail({
  to,
  subject,
  text,
  replyTo,
  idempotencyKey,
}: Message): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return "not-configured";

  for (const [i, from] of SENDERS.entries()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            ...(idempotencyKey && { "Idempotency-Key": `${idempotencyKey}/${i}` }),
          },
          body: JSON.stringify({
            from,
            to,
            reply_to: replyTo,
            subject: subject.replace(/[\r\n]+/g, " "),
            text,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) return "sent";

        console.error(`Resend refused email from ${from}: ${res.status} ${await res.text()}`);
        if (res.status === 429 && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          continue;
        }
        if (res.status === 403) break; // try the next sender
        return "failed";
      } catch (err) {
        console.error("Could not reach Resend:", err);
        return "failed";
      }
    }
  }
  return "failed";
}

export function sendToOwner(message: Omit<Message, "to">) {
  return sendEmail({ ...message, to: OWNER_EMAIL });
}

function formatDate(isoDate: string) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export async function sendBookingEmails(booking: {
  key: string;
  serviceName: string;
  durationMinutes: number;
  date: string;
  time: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  notes?: string;
  paymentNote?: string;
  /** undefined means the booking could not be added to the calendar. */
  calendarEvent?: { htmlLink?: string | null };
}) {
  const session = `${booking.serviceName} (${booking.durationMinutes} min)`;
  const when = `${formatDate(booking.date)} at ${booking.time} (Hawaii time)`;

  // Client first, so the owner's alert can say if the client was not reached.
  const clientResult = booking.clientEmail
    ? await sendEmail({
        to: booking.clientEmail,
        replyTo: OWNER_EMAIL,
        idempotencyKey: `booking-client/${booking.key}`,
        subject: `Your Body Awakening booking: ${booking.serviceName}`,
        text: [
          `Aloha ${booking.clientName},`,
          "",
          "Thank you for booking with Body Awakening. Your session is confirmed.",
          "",
          session,
          when,
          booking.paymentNote,
          "",
          `If you need to change anything, just reply to this email or call ${SITE_PHONE}.`,
          "",
          "Jason",
          "Body Awakening",
        ]
          .filter((line) => line !== undefined)
          .join("\n"),
      })
    : "failed";

  const ownerResult = await sendToOwner({
    replyTo: booking.clientEmail || undefined,
    idempotencyKey: `booking-owner/${booking.key}`,
    subject: `New booking: ${booking.clientName}, ${formatDate(booking.date)} at ${booking.time}`,
    text: [
      "You have a new booking from the website.",
      "",
      session,
      when,
      booking.paymentNote,
      "",
      `Client: ${booking.clientName}`,
      `Email: ${booking.clientEmail || "not given"}`,
      booking.clientPhone && `Phone: ${booking.clientPhone}`,
      booking.notes && `Notes: ${booking.notes}`,
      "",
      booking.calendarEvent
        ? `It is on your Google Calendar.${booking.calendarEvent.htmlLink ? ` ${booking.calendarEvent.htmlLink}` : ""}`
        : "IMPORTANT: this booking could NOT be added to your Google Calendar. Please add it by hand.",
      clientResult === "sent"
        ? "The client has been emailed a confirmation."
        : "IMPORTANT: the client could NOT be emailed a confirmation. Please confirm the session with them yourself.",
    ]
      .filter((line) => typeof line === "string")
      .join("\n"),
  });

  if (ownerResult !== "sent" || clientResult !== "sent") {
    console.error(`Booking emails for ${booking.key}: owner ${ownerResult}, client ${clientResult}`);
  }
}
