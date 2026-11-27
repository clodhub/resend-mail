// The com.clodhub/mail message, its checks, and the helpers emails are written with.

export type Attachment = { filename: string; content: string; contentType: string; contentId?: string };
export type MailMessage = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  attachments?: Attachment[];
};
export type SendResult = { ok: true; id: string } | { ok: false; code: "INVALID_MESSAGE" | "NOT_CONFIGURED" | "PROVIDER_ERROR"; message: string };

export interface Mail {
  readonly mode: "live" | "simulated";
  readonly from: string;
  readonly business: string;
  send(message: MailMessage): Promise<SendResult>;
  outbox(): readonly MailMessage[];
}

export const MAXIMUM_RECIPIENTS = 50;
export const MAXIMUM_ATTACHMENT_TEXT = 40_000_000;

const MESSAGE_FIELDS = new Set(["to", "subject", "html", "text", "replyTo", "attachments"]);
const ATTACHMENT_FIELDS = new Set(["filename", "content", "contentType", "contentId"]);
const LOCAL_PART = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TOP_LABEL = /^(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/;
const CONTROL = /[\u0000-\u001F\u007F]/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MEDIA_TYPE = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/;
const CONTENT_ID = /^[A-Za-z0-9._@-]{1,127}$/;

// The source escaped user text this way before putting it in email HTML (see SOURCE.md).
export function escapeHtml(text: unknown): string {
  const value = text === null || text === undefined ? "" : String(text);
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// An ASCII address with a dotted domain; display names ("Ana <ana@example.com>") are not addresses.
export function isEmailAddress(text: unknown): text is string {
  if (typeof text !== "string" || text.length > 254) return false;
  const at = text.lastIndexOf("@");
  if (at < 1) return false;
  const local = text.slice(0, at);
  const labels = text.slice(at + 1).split(".");
  return local.length <= 64 && LOCAL_PART.test(local) && labels.length >= 2 && labels.every((label) => DOMAIN_LABEL.test(label))
    && TOP_LABEL.test(labels[labels.length - 1]);
}

// The From header: the name bare when it is plain words, else quoted.
export function fromHeader(name: string, address: string): string {
  const display = /^[A-Za-z0-9 -]+$/.test(name) ? name : `"${name.replace(/["\\]/g, (character) => `\\${character}`)}"`;
  return `${display} <${address}>`;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const invalid = (message: string) => ({ ok: false as const, code: "INVALID_MESSAGE" as const, message });

export function copyMessage(message: MailMessage): MailMessage {
  const copy: MailMessage = { ...message, to: Array.isArray(message.to) ? [...message.to] : message.to };
  if (message.attachments) copy.attachments = message.attachments.map((file) => ({ ...file }));
  return copy;
}

// A copy of the message when com.clodhub/mail allows it.
export function checkMessage(message: unknown): { ok: true; message: MailMessage } | ReturnType<typeof invalid> {
  if (!isPlainObject(message)) return invalid("the message is not an object");
  for (const key of Object.keys(message)) if (!MESSAGE_FIELDS.has(key)) return invalid(`unknown field ${key}`);
  const { to, subject, html, text, replyTo, attachments } = message;

  let recipients: string | string[];
  if (typeof to === "string") {
    if (!isEmailAddress(to)) return invalid(to === "" ? "no recipient" : `${JSON.stringify(to)} is not an email address`);
    recipients = to;
  } else if (Array.isArray(to)) {
    if (to.length === 0) return invalid("no recipient");
    if (to.length > MAXIMUM_RECIPIENTS) return invalid(`at most ${MAXIMUM_RECIPIENTS} recipients`);
    for (const address of to) if (!isEmailAddress(address)) return invalid(`${JSON.stringify(address)} is not an email address`);
    recipients = [...to];
  } else {
    return invalid("no recipient");
  }

  if (typeof subject !== "string" || subject.trim() === "") return invalid("the subject is empty");
  if (CONTROL.test(subject)) return invalid("the subject has a line break or another control character");
  if (typeof html !== "string" || html.trim() === "") return invalid("the HTML is empty");
  const copy: MailMessage = { to: recipients, subject, html };
  if (text !== undefined) {
    if (typeof text !== "string") return invalid("text is text");
    copy.text = text;
  }
  if (replyTo !== undefined) {
    if (!isEmailAddress(replyTo)) return invalid(`replyTo ${JSON.stringify(replyTo)} is not an email address`);
    copy.replyTo = replyTo;
  }

  if (attachments !== undefined) {
    if (!Array.isArray(attachments)) return invalid("attachments is a list");
    let size = 0;
    const files: Attachment[] = [];
    for (const [index, item] of attachments.entries()) {
      const where = `attachments[${index}]`;
      if (!isPlainObject(item)) return invalid(`${where} is not an object`);
      for (const key of Object.keys(item)) if (!ATTACHMENT_FIELDS.has(key)) return invalid(`${where}: unknown field ${key}`);
      const { filename, content, contentType, contentId } = item;
      if (typeof filename !== "string" || filename === "" || filename.length > 255 || CONTROL.test(filename)) return invalid(`${where}.filename is a file name`);
      if (typeof content !== "string" || content.length % 4 !== 0 || !BASE64.test(content)) return invalid(`${where}.content is base64`);
      if (typeof contentType !== "string" || !MEDIA_TYPE.test(contentType)) return invalid(`${where}.contentType is a media type such as image/png`);
      if (contentId !== undefined && (typeof contentId !== "string" || !CONTENT_ID.test(contentId))) {
        return invalid(`${where}.contentId is 1 to 127 letters, digits and . _ @ -`);
      }
      size += content.length;
      const file: Attachment = { filename, content, contentType };
      if (contentId !== undefined) file.contentId = contentId;
      files.push(file);
    }
    if (size > MAXIMUM_ATTACHMENT_TEXT) return invalid("the attachments are more than 40,000,000 characters of base64");
    copy.attachments = files;
  }
  return { ok: true, message: copy };
}
