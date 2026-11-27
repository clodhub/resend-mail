# Resend mail component

## Purpose and facilities
The web shop emails booking confirmations, cancellations, gift cards (with a QR code shown inline), member vouchers and the owner's copies. This component sends them through Resend's REST API with `fetch`, from `<sender name> <address>`, without the resend package. It checks each message before sending (recipients, subject, body, reply address, attachments) and answers with a value: the message id, or `INVALID_MESSAGE`, `NOT_CONFIGURED` or `PROVIDER_ERROR` with the reason, so a refused or failed send is never taken for a sent one. `escapeHtml` makes what customers typed safe inside the HTML, as the source did. With `simulate: true` it sends nothing and keeps the messages in the client's outbox, for trials and tests.

Facilities: `mail` (Booking, gift card and owner emails through Resend, with inline images, checked before sending, or kept in an outbox in simulated mode).

## User inputs
`senderName` is the name the emails come from (a label: ASCII letters, digits, spaces and hyphens; `Shop` by default); for a shop name with other characters, such as accents, the application passes it as the `senderName` option instead. `fromVariable` and `businessVariable` name the server's environment variables that hold the sender address and the shop's own address for owner copies and replies (`EMAIL_FROM` and `EMAIL_BUSINESS` by default): no setting grammar holds an email address. `apiKeyVariable` names the variable with the Resend API key (`RESEND_API_KEY`), and `apiKey` is the reference to that key in the owner's secret store; the code reads the key from the variable.

- `senderName` (string, label; optional; default `Shop`)
- `fromVariable` (string, environment; optional; default `EMAIL_FROM`)
- `businessVariable` (string, environment; optional; default `EMAIL_BUSINESS`)
- `apiKeyVariable` (string, environment; optional; default `RESEND_API_KEY`)
- `apiKey` (string, identifier; optional; secret, supplied only by reference)

## Artefacts and dependencies
`component.json` maps every `implementation/` source into `components/resend-mail/`:

- `implementation/server/index.ts` -> `components/resend-mail/server/index.ts`
- `implementation/server/mail.ts` -> `components/resend-mail/server/mail.ts`
- `implementation/server/message.ts` -> `components/resend-mail/server/message.ts`
- `implementation/server/settings.ts` -> `components/resend-mail/server/settings.ts`

Dependencies: none.
`tools.lock.json` pins verification tools: node 26.5. Licence: `Apache-2.0` (`LICENCE`, `NOTICE`).

## Provided interfaces
- `interfaces/mail.json` defines `mail` (com.clodhub/mail) version 1.0.0.

The server entry `server/index.ts` exports `createMail(options)`, which returns a client: `mode`, `from` (`Example Studio <bookings@example.com>`, empty without a sender address), `business` (the shop's address, empty without one), `send(message)` and `outbox()` (the client's last 1,000 messages in simulated mode, always empty live); and `escapeHtml(text)` and `isEmailAddress(text)`. A message is `{ to, subject, html, text?, replyTo?, attachments?: [{ filename, content (base64), contentType, contentId? }] }`. `send` answers `{ ok: true, id }` or `{ ok: false, code, message }` with `INVALID_MESSAGE`, `NOT_CONFIGURED` or `PROVIDER_ERROR`. It also exports `DEFAULT_SETTINGS`, `settingsFrom` and `installedSettings`.

Not simulated: Resend's quotas, its rate limit and its check that the sender's domain is verified; a message the simulated mode keeps can still be refused live (`PROVIDER_ERROR`).

## Required interfaces
None.

## Integration
Server only. The application creates one client per process with `createMail({ senderName: shop.name })`, or with `simulate: true` for a trial, and its email templates call `send`. Owner copies go `to: mail.business` and customer emails take `replyTo: mail.business`, as the source's did. Escape every value people typed with `escapeHtml` before putting it in HTML. An inline image is an attachment with a `contentId` and `<img src="cid:<contentId>">` in the HTML. The outbox belongs to the client: to see every route's messages in a trial, keep the client on `globalThis`, as the application keeps its records store.

## Visual definition and connected examples
`visual/definition.json` maps its ports to the provided and required interfaces. `visual/examples/connected.json` connects the component to an illustrative application consumer. Both image formats and a text description are retained under `visual/output/`.

## Infrastructure
A Resend account with a verified domain (Resend sends only to the account's own address until a domain is verified), the sender address on that domain in `EMAIL_FROM`, and an API key in `RESEND_API_KEY`. The package deploys nothing. Simulated mode needs no account and no network.

## Verification
`tests/web.test.ts` drives live mode with a `fetch` double: the request Resend's API takes (address, headers, `from` with the sender name, `to` as a list, `reply_to`, `text`, attachments with `content_type` and `content_id`), Resend's refusals, an answer without an id and a lost connection as `PROVIDER_ERROR`, and `NOT_CONFIGURED` without the key or a sender address, with no request. It also checks the settings template, addresses from renamed variables, quoting of sender names, the outbox and its limit, escaping, addresses and the example. The mail class's own suite (`classes/mail-class/check.mjs`) checks the shared behaviour in simulated mode: the addresses from the variables the settings name, messages kept in order as copies, the refused messages, escaping, addresses, and a live client without its key refusing without a request.

- `node --test tests/web.test.ts` (web, required-local; tools: node 26.5)

## Scenarios and presentation
A customer books a massage and gets a confirmation from Example Studio while the owner gets a copy with the cancellation link. A gift card buyer's friend gets the card with its QR code. A developer runs the shop on a laptop in simulated mode and reads the emails in the outbox instead of an inbox.

## Updates and removal
Patch updates replace the files only; the component stores nothing (Resend keeps 30 days of sent mail). Removing it stops the shop's emails; remove the API key from the server.
