# Resend mail instructions

## For the agent
Select this component for the mail slot when the shop sends booking, gift card or member emails. Leave `senderName` at its default and have the application pass the shop's name as the `senderName` option (the setting's grammar cannot hold accents or punctuation). For a trial (the recipe's `live` answer is no) the application creates the client with `simulate: true` and no secret is needed; for a live site set `apiKey` to the owner's secret reference and ask the owner for the sender and shop addresses, which go into `EMAIL_FROM` and `EMAIL_BUSINESS` on the server. Connect the provided `mail` to the application's email code.

- Select package `pkg:clod/com.clodhub/resend-mail` version `0.1.0`.
- Settings to configure:
  - `senderName` (string, label; optional; default `Shop`)
  - `fromVariable` (string, environment; optional; default `EMAIL_FROM`)
  - `businessVariable` (string, environment; optional; default `EMAIL_BUSINESS`)
  - `apiKeyVariable` (string, environment; optional; default `RESEND_API_KEY`)
  - `apiKey` (string, identifier; optional; secret, supplied only by reference)
- Connect the provided `mail` (com.clodhub/mail 1.0.0) to the consumer that needs it.
- Secrets are given by reference (`secretRef`) only, never by value.

## For the developer
In Resend, add and verify the shop's domain, create an API key and put it in `RESEND_API_KEY`; put the sender address (on the verified domain, such as bookings@studio.example.com) in `EMAIL_FROM` and the shop's own address in `EMAIL_BUSINESS`. The free plan sends 100 emails a day and 3,000 a month; a booking sends about two (customer and owner) and a gift card three. To check it works: `await createMail().send({ to: 'you@example.com', subject: 'Test', html: '<p>Test</p>' })` gives `ok: true` and an id; `NOT_CONFIGURED` names the variable that is empty and `PROVIDER_ERROR` carries Resend's reason.

An email with the gift card's QR code shown inline, as the source sent it (the application draws the PNG):

```ts
await mail.send({
  to: card.recipientEmail, replyTo: mail.business, subject: `${card.senderName} sent you a gift`,
  html: `<p>${escapeHtml(card.message)}</p><img src="cid:qrcode" alt="">`,
  attachments: [{ filename: "qrcode.png", content: png.toString("base64"), contentType: "image/png", contentId: "qrcode" }],
});
```

## How to check
From the component directory:

- `node --test tests/web.test.ts` (web, required-local; tools: node 26.5)
- `python3 -m clod review <digest> --store STORE --policy POLICY --trusted --allow-network` runs the packaged checks.
