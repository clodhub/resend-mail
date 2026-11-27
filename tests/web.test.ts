import assert from "node:assert/strict";
import test from "node:test";
import { createMail, DEFAULT_SETTINGS, escapeHtml, installedSettings, isEmailAddress, settingsFrom, type MailMessage } from "../implementation/server/index.ts";
import { ENDPOINT, requestBody } from "../implementation/server/mail.ts";
import { checkMessage, fromHeader } from "../implementation/server/message.ts";
import { confirmBooking } from "../examples/consumer.ts";
import { importRendered, placeholders } from "./render.ts";

const template = new URL("../implementation/server/settings.ts", import.meta.url);
const env = { RESEND_API_KEY: "re_test_double", EMAIL_FROM: "bookings@example.com", EMAIL_BUSINESS: "hello@example.com" };

type Call = { url: string; method: string; headers: Headers; body: unknown };

// A fetch double: answers each request with the next reply and keeps what was sent.
function resend(...replies: Array<() => Response>) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), method: init.method ?? "GET", headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    const reply = replies.shift();
    if (!reply) throw new Error("no reply left");
    return reply();
  }) as typeof fetch;
  return { fetcher, calls };
}
const answer = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// The source's gift card email to its recipient, with the QR code shown inline (see SOURCE.md).
const giftEmail = (): MailMessage => ({
  to: "luis@example.com",
  subject: "Ana sent you an Example Studio gift!",
  html: '<p>A gift for you from Ana</p><img src="cid:qrcode" alt="">',
  attachments: [{ filename: "qrcode.png", content: "iVBORw0KGgo=", contentType: "image/png", contentId: "qrcode" }],
});

test("the settings template names only declared plain settings and renders to the defaults", async () => {
  assert.deepEqual(placeholders(template).sort(), ["apiKeyVariable", "businessVariable", "fromVariable", "senderName"]);
  // The defaults declared in authoring/spec.json collect.
  const rendered = await importRendered<{ rawSettings: Record<string, string> }>(template,
    { senderName: "Shop", fromVariable: "EMAIL_FROM", businessVariable: "EMAIL_BUSINESS", apiKeyVariable: "RESEND_API_KEY" });
  assert.deepEqual(settingsFrom(rendered.rawSettings), DEFAULT_SETTINGS);
  assert.deepEqual(installedSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(settingsFrom({ senderName: "Example Studio", apiKeyVariable: "SHOP_RESEND_KEY" }),
    { senderName: "Example Studio", fromVariable: "EMAIL_FROM", businessVariable: "EMAIL_BUSINESS", apiKeyVariable: "SHOP_RESEND_KEY" });
  for (const wrong of [{ senderName: "Café Rosa" }, { senderName: "" }, { senderName: "1 Studio" }, { fromVariable: "email_from" }, { apiKeyVariable: "" }]) {
    assert.throws(() => settingsFrom(wrong), RangeError, JSON.stringify(wrong));
  }
});

test("a live message goes from 'name <EMAIL_FROM>' with the source's reply address and inline QR code", async () => {
  const double = resend(answer(200, { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" }), answer(200, { id: "5b8c0a11-2f4d-4c55-9e5e-0d2b6a7c9f10" }));
  const mail = createMail({ env, fetch: double.fetcher, settings: { senderName: "Example Studio" } });
  assert.deepEqual([mail.mode, mail.from, mail.business], ["live", "Example Studio <bookings@example.com>", "hello@example.com"]);
  assert.deepEqual(await mail.send(giftEmail()), { ok: true, id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" });
  const [call] = double.calls;
  assert.deepEqual([call.url, call.method], ["https://api.resend.com/emails", "POST"]);
  assert.equal(ENDPOINT, call.url);
  assert.equal(call.headers.get("authorization"), "Bearer re_test_double");
  assert.equal(call.headers.get("content-type"), "application/json");
  assert.equal(call.headers.get("user-agent"), "clodhub-resend-mail/0.1.0");
  assert.deepEqual(call.body, {
    from: "Example Studio <bookings@example.com>",
    to: ["luis@example.com"],
    subject: "Ana sent you an Example Studio gift!",
    html: '<p>A gift for you from Ana</p><img src="cid:qrcode" alt="">',
    attachments: [{ filename: "qrcode.png", content: "iVBORw0KGgo=", content_type: "image/png", content_id: "qrcode" }],
  });
  const confirmation = { to: ["ana@example.com", "luis@example.com"], replyTo: mail.business, subject: "Your booking is confirmed", html: "<p>See you soon</p>", text: "See you soon" };
  assert.equal((await mail.send(confirmation)).ok, true);
  assert.deepEqual(double.calls[1].body, {
    from: "Example Studio <bookings@example.com>", to: ["ana@example.com", "luis@example.com"], subject: "Your booking is confirmed",
    html: "<p>See you soon</p>", text: "See you soon", reply_to: "hello@example.com",
  });
  assert.deepEqual(mail.outbox(), []);
});

test("Resend's refusals and outages are PROVIDER_ERROR, never a sent message", async () => {
  const double = resend(
    answer(403, { statusCode: 403, name: "validation_error", message: "The example.com domain is not verified. Please, add and verify your domain." }),
    answer(429, { statusCode: 429, name: "daily_quota_exceeded", message: "You have exceeded your daily email sending quota." }),
    () => new Response("<html>Bad gateway</html>", { status: 502 }),
    answer(200, { object: "email" }),
    () => {
      throw new TypeError("fetch failed");
    },
  );
  const mail = createMail({ env, fetch: double.fetcher });
  const results = [];
  for (let index = 0; index < 5; index++) results.push(await mail.send(giftEmail()));
  assert.deepEqual(results, [
    { ok: false, code: "PROVIDER_ERROR", message: "validation_error: The example.com domain is not verified. Please, add and verify your domain." },
    { ok: false, code: "PROVIDER_ERROR", message: "daily_quota_exceeded: You have exceeded your daily email sending quota." },
    { ok: false, code: "PROVIDER_ERROR", message: "Resend answered 502" },
    { ok: false, code: "PROVIDER_ERROR", message: "Resend answered 200" },
    { ok: false, code: "PROVIDER_ERROR", message: "Resend could not be reached: fetch failed" },
  ]);
});

test("without its API key or a sender address a live client sends nothing; a bad message is refused first", async () => {
  const double = resend();
  const noKey = createMail({ env: { ...env, RESEND_API_KEY: " " }, fetch: double.fetcher });
  assert.deepEqual(await noKey.send(giftEmail()), { ok: false, code: "NOT_CONFIGURED", message: "RESEND_API_KEY is not set" });
  const refusedFirst = await noKey.send({ ...giftEmail(), to: "luis" });
  assert.equal(!refusedFirst.ok && refusedFirst.code, "INVALID_MESSAGE");
  const renamed = createMail({ env, settings: { apiKeyVariable: "SHOP_RESEND_KEY" }, fetch: double.fetcher });
  assert.deepEqual(await renamed.send(giftEmail()), { ok: false, code: "NOT_CONFIGURED", message: "SHOP_RESEND_KEY is not set" });
  const noSender = createMail({ env: { ...env, EMAIL_FROM: "noreply" }, fetch: double.fetcher });
  assert.equal(noSender.from, "");
  assert.deepEqual(await noSender.send(giftEmail()), { ok: false, code: "NOT_CONFIGURED", message: "EMAIL_FROM does not hold an email address" });
  assert.equal(double.calls.length, 0);
});

test("addresses come from the variables the settings name, without surrounding space", () => {
  const mail = createMail({ simulate: true, env: { SHOP_FROM: " bookings@example.com\n", SHOP_OWNER: "hello@example.com" },
    settings: { fromVariable: "SHOP_FROM", businessVariable: "SHOP_OWNER", senderName: "Example Studio" } });
  assert.deepEqual([mail.from, mail.business], ["Example Studio <bookings@example.com>", "hello@example.com"]);
  assert.equal(createMail({ simulate: true, env: {} }).from, "");
  assert.equal(createMail({ simulate: true, env, senderName: "Salón Ejemplo" }).from, '"Salón Ejemplo" <bookings@example.com>');
  assert.throws(() => createMail({ simulate: true, env, senderName: "Example\tStudio" }), RangeError);
  assert.equal(fromHeader("Smith, Jones & Co.", "a@example.com"), '"Smith, Jones & Co." <a@example.com>');
  assert.equal(fromHeader('The "Best" \\ Studio', "a@example.com"), '"The \\"Best\\" \\\\ Studio" <a@example.com>');
});

test("simulated messages wait in the client's own outbox, the last 1,000, in order", async () => {
  const mail = createMail({ simulate: true, env: {} });
  for (let index = 0; index < 1002; index++) {
    const result = await mail.send({ to: "ana@example.com", subject: `Message ${index}`, html: "<p>Hello</p>" });
    assert.equal(result.ok, true);
  }
  const kept = mail.outbox();
  assert.equal(kept.length, 1000);
  assert.deepEqual([kept[0].subject, kept[999].subject], ["Message 2", "Message 1001"]);
  assert.deepEqual(createMail({ simulate: true, env: {} }).outbox(), []);
});

test("escapeHtml is the source's escaping of what people typed", () => {
  assert.equal(escapeHtml(`Para "Ana" & <b>Luis</b>, con cariño de O'Brien`), "Para &quot;Ana&quot; &amp; &lt;b&gt;Luis&lt;/b&gt;, con cariño de O&#39;Brien");
  assert.deepEqual([escapeHtml(null), escapeHtml(undefined), escapeHtml(60), escapeHtml(false)], ["", "", "60", "false"]);
});

test("isEmailAddress accepts whole addresses only", () => {
  assert.deepEqual(["ana@example.com", "ana+gifts@mail.example.es", "a@b.co"].map(isEmailAddress), [true, true, true]);
  assert.deepEqual(["@", "ana@", "ana@localhost", "ana@example.c", "ana@exa_mple.com", `ana@${"a".repeat(64)}.com`, `${"a".repeat(250)}@b.com`].map(isEmailAddress),
    [false, false, false, false, false, false, false]);
});

test("messages are copied as given; the live request names them as Resend does", () => {
  const message = giftEmail();
  const checked = checkMessage(message);
  assert.ok(checked.ok);
  assert.deepEqual(checked.message, message);
  assert.notEqual(checked.message.attachments, message.attachments);
  assert.deepEqual(requestBody("Shop <a@example.com>", { to: "ana@example.com", subject: "Hi", html: "<p>Hi</p>", text: "" }),
    { from: "Shop <a@example.com>", to: ["ana@example.com"], subject: "Hi", html: "<p>Hi</p>", text: "" });
  assert.equal(checkMessage({ ...message, attachments: [{ ...message.attachments![0], content: "iVBORw0KGgo" }] }).ok, false);
});

test("the example confirms a booking to the customer and copies the owner", async () => {
  assert.deepEqual(await confirmBooking(), [
    "Example Studio <bookings@example.com> to ana@example.com: Your booking is confirmed",
    "Example Studio <bookings@example.com> to hello@example.com: New booking: Relaxing Massage",
  ]);
});
