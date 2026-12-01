import { createMail, escapeHtml } from "../implementation/server/index.ts";

// Example Shop confirms a booking to the customer, with the name she typed escaped, and sends the owner a copy.
export async function confirmBooking(): Promise<string[]> {
  const mail = createMail({
    simulate: true,
    env: { EMAIL_FROM: "bookings@example.com", EMAIL_BUSINESS: "hello@example.com" },
    senderName: "Example Shop",
  });
  const name = "Ana <Ruiz>";
  const customer = await mail.send({
    to: "ana@example.com",
    replyTo: mail.business,
    subject: "Your booking is confirmed",
    html: `<p>Hello ${escapeHtml(name)}, see you on 5 June at 10:00 for Example service 1 (60 minutes).</p>`,
  });
  const owner = await mail.send({
    to: mail.business,
    subject: "New booking: Example service 1",
    html: `<p>${escapeHtml(name)} booked 5 June at 10:00.</p>`,
  });
  if (!customer.ok) throw new Error(customer.message);
  if (!owner.ok) throw new Error(owner.message);
  return mail.outbox().map((message) => `${mail.from} to ${[message.to].flat().join(", ")}: ${message.subject}`);
}
