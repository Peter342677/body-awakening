import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe, stripeEnabled } from "@/lib/stripe";
import { createCalendarEvent } from "@/lib/calendar";
import { sendBookingEmails } from "@/lib/email";
import { SERVICES } from "@/lib/services";

export async function POST(req: Request) {
  if (!stripeEnabled || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Stripe not configured" }, { status: 501 });
  }

  const stripe = getStripe();
  const sig = req.headers.get("stripe-signature");
  const rawBody = await req.text();

  let event;
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      sig ?? "",
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const meta = session.metadata ?? {};
    const service = SERVICES.find((s) => s.slug === meta.serviceSlug);

    if (service && meta.date && meta.time) {
      const booking = {
        serviceName: service.name,
        durationMinutes: Number(meta.durationMinutes) || 60,
        date: meta.date,
        time: meta.time,
        clientName: meta.name || "Client",
        clientEmail: session.customer_email ?? "",
        clientPhone: meta.phone,
        notes: meta.notes,
        paymentNote: meta.paymentNote,
      };

      let calendarEvent: Awaited<ReturnType<typeof createCalendarEvent>> = null;
      try {
        calendarEvent = await createCalendarEvent({ ...booking, bookingKey: session.id });
      } catch (err) {
        console.error("Failed to create calendar event for paid booking:", err);
      }

      // Stripe redelivers events. A booking already on the calendar was handled before,
      // so don't email the client or Jason about it a second time.
      if (!calendarEvent?.alreadyExisted) {
        await sendBookingEmails({
          ...booking,
          key: session.id,
          calendarEvent: calendarEvent ?? undefined,
        });
      }
    }

    console.log("Booking confirmed:", session.id);
  }

  return NextResponse.json({ received: true });
}
