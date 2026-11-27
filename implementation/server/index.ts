// The entry module of resend-mail's server code: everything code outside the component may use.
export { createMail, DEFAULT_SETTINGS, installedSettings, settingsFrom } from "./mail.ts";
export type { CreateOptions, ResendMailSettings } from "./mail.ts";
export { escapeHtml, isEmailAddress } from "./message.ts";
export type { Attachment, Mail, MailMessage, SendResult } from "./message.ts";
