# Source mapping

Reference revision: `219d7dc979278f850fe0efd83c5e11eee26c3217` of `george-mcintyre/totalsculpt` (the totalsculpt.com web monorepo). Paths below are relative to that repository's root.

The source sent every email through the `resend` package (6.9.3 in `web/pnpm-lock.yaml`), with a client and the two addresses set up again in each of three files. This component is that client, behind the provider-neutral `com.clodhub/mail` interface, with the simulated outbox the web shop design asks for.

- `implementation/server/mail.ts` <- the client and the sends:
  - the client from `RESEND_API_KEY`, the sender address from `EMAIL_FROM` and the shop's address from `EMAIL_BUSINESS`: `web/apps/beauty-center/src/lib/email.ts:1-7`, `web/apps/beauty-center/src/lib/email-reservation.ts:1-7`, `web/apps/beauty-center/src/app/api/email-verify/send/route.ts:2-6`;
  - each send from `Total Sculpt <EMAIL_FROM>` with `to`, `replyTo` the shop's address, `subject`, `html` and attachments: `web/apps/beauty-center/src/lib/email.ts:71-78,86-94,100-107,114-120`, `web/apps/beauty-center/src/lib/email-reservation.ts:225-297`.
  - Generalised: the resend package became `fetch` to `POST https://api.resend.com/emails` with the names Resend's REST API takes (`reply_to`, `content_type`, `content_id`, `to` as a list), as the package maps them; the sender name is a setting or an option instead of the brand; the variable names are settings and the addresses have no fallback; every send answers with a value, and Resend's refusals and lost connections are `PROVIDER_ERROR`.
  - New: the simulated mode and its outbox.
- `implementation/server/message.ts` <- `escapeHtml`, the same five replacements: `web/apps/beauty-center/src/lib/gift-fulfilment.ts:37-45`; the address check: `web/apps/beauty-center/src/app/api/email-verify/send/route.ts:11`; the inline QR code attachment (`content`, `filename`, `contentType`, `contentId: 'qrcode'`): `web/apps/beauty-center/src/lib/email.ts:49-59`.
  - Generalised: `escapeHtml` takes any value; the address check is a full one (ASCII local part, dotted domain, lengths); attachment content is base64 text (the source passed a Buffer to the package); the checks of a whole message are new, so a message Resend would refuse is refused before any request, in both modes.
- `implementation/server/settings.ts`: new; the settings template clod renders at install.
- `implementation/server/index.ts`: new; the entry module.
- `tests/web.test.ts`: new; the test names name the source behaviours they check.
- `examples/consumer.ts`: new.

Left behind: the email templates and their texts (`lib/email.ts`, `lib/email-reservation.ts`, `app/api/email-verify/send/route.ts:21-59`), which become the application's `src/emails/*.ts`; the QR code drawing (the `qrcode` package, `lib/email.ts:48-53`), which stays in the application; the two-language helper `t` (`lib/email.ts:12-14`), which the translations component replaces.
