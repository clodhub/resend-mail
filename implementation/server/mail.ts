import { checkMessage, copyMessage, fromHeader, isEmailAddress, isPlainObject, type Mail, type MailMessage, type SendResult } from "./message.ts";
import { rawSettings } from "./settings.ts";

export type ResendMailSettings = { senderName: string; fromVariable: string; businessVariable: string; apiKeyVariable: string };

export const DEFAULT_SETTINGS: ResendMailSettings = {
  senderName: "Shop",
  fromVariable: "EMAIL_FROM",
  businessVariable: "EMAIL_BUSINESS",
  apiKeyVariable: "RESEND_API_KEY",
};

// A value still in its {{name}} form (the source, before installation renders it) takes the default.
const unrendered = (value: unknown) => typeof value === "string" && /^\{\{[A-Za-z][A-Za-z0-9_.-]*\}\}$/.test(value);
const LABEL = /^[A-Za-z][A-Za-z0-9 -]{0,63}$/;
const ENVIRONMENT = /^[A-Z][A-Z0-9_]{0,63}$/;
const VARIABLES = ["fromVariable", "businessVariable", "apiKeyVariable"] as const;

export function settingsFrom(raw: { senderName?: unknown; fromVariable?: unknown; businessVariable?: unknown; apiKeyVariable?: unknown }): ResendMailSettings {
  const pick = (name: keyof ResendMailSettings) => (raw[name] === undefined || unrendered(raw[name]) ? DEFAULT_SETTINGS[name] : raw[name]);
  const senderName = pick("senderName");
  if (typeof senderName !== "string" || !LABEL.test(senderName)) {
    throw new RangeError("senderName is a label: a letter, then letters, digits, spaces and hyphens, at most 64 in all");
  }
  const settings: ResendMailSettings = { ...DEFAULT_SETTINGS, senderName };
  for (const name of VARIABLES) {
    const value = pick(name);
    if (typeof value !== "string" || !ENVIRONMENT.test(value)) throw new RangeError(`${name} is an environment variable name such as ${DEFAULT_SETTINGS[name]}`);
    settings[name] = value;
  }
  return settings;
}

export const installedSettings = (): ResendMailSettings => settingsFrom(rawSettings);

export const ENDPOINT = "https://api.resend.com/emails";
// Resend refuses requests without a User-Agent header.
const USER_AGENT = "clodhub-resend-mail/0.1.0";
const OUTBOX_LIMIT = 1000;

export type CreateOptions = {
  env?: Record<string, string | undefined>;
  settings?: Partial<ResendMailSettings>;
  senderName?: string;
  fetch?: typeof fetch;
  simulate?: boolean;
};

// The body of POST /emails: Resend's REST names, as the resend package sends them.
export function requestBody(from: string, message: MailMessage): Record<string, unknown> {
  const body: Record<string, unknown> = { from, to: Array.isArray(message.to) ? message.to : [message.to], subject: message.subject, html: message.html };
  if (message.text !== undefined) body.text = message.text;
  if (message.replyTo !== undefined) body.reply_to = message.replyTo;
  if (message.attachments) {
    body.attachments = message.attachments.map((file) => {
      const attachment: Record<string, string> = { filename: file.filename, content: file.content, content_type: file.contentType };
      if (file.contentId !== undefined) attachment.content_id = file.contentId;
      return attachment;
    });
  }
  return body;
}

function resendError(status: number, reply: unknown): string {
  if (!isPlainObject(reply) || typeof reply.message !== "string") return `Resend answered ${status}`;
  return typeof reply.name === "string" ? `${reply.name}: ${reply.message}` : reply.message;
}

// A mail client with the installed settings: live with Resend, or simulated (an outbox, nothing sent) when options.simulate is true.
export function createMail(options: CreateOptions = {}): Mail {
  const settings = settingsFrom({ ...installedSettings(), ...options.settings });
  const name = options.senderName === undefined ? settings.senderName : options.senderName;
  if (typeof name !== "string" || name.trim() === "" || name.length > 200 || /[\u0000-\u001F\u007F]/.test(name)) {
    throw new RangeError("senderName is 1 to 200 characters without control characters");
  }
  const env = options.env ?? process.env;
  const read = (variable: string) => {
    const value = env[variable];
    return typeof value === "string" ? value.trim() : "";
  };
  const address = read(settings.fromVariable);
  const owner = read(settings.businessVariable);
  const from = isEmailAddress(address) ? fromHeader(name.trim(), address) : "";
  const business = isEmailAddress(owner) ? owner : "";

  if (options.simulate) {
    const kept: MailMessage[] = [];
    return {
      mode: "simulated",
      from,
      business,
      async send(message) {
        const checked = checkMessage(message);
        if (!checked.ok) return checked;
        kept.push(checked.message);
        if (kept.length > OUTBOX_LIMIT) kept.splice(0, kept.length - OUTBOX_LIMIT);
        return { ok: true, id: crypto.randomUUID() };
      },
      outbox: () => kept.map(copyMessage),
    };
  }

  const fetcher = options.fetch ?? fetch;
  return {
    mode: "live",
    from,
    business,
    async send(message): Promise<SendResult> {
      const checked = checkMessage(message);
      if (!checked.ok) return checked;
      const key = read(settings.apiKeyVariable);
      if (!key) return { ok: false, code: "NOT_CONFIGURED", message: `${settings.apiKeyVariable} is not set` };
      if (!from) return { ok: false, code: "NOT_CONFIGURED", message: `${settings.fromVariable} does not hold an email address` };
      let response: Response;
      try {
        response = await fetcher(ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": USER_AGENT },
          body: JSON.stringify(requestBody(from, checked.message)),
        });
      } catch (error) {
        return { ok: false, code: "PROVIDER_ERROR", message: `Resend could not be reached: ${error instanceof Error ? error.message : String(error)}` };
      }
      let reply: unknown = null;
      try {
        reply = await response.json();
      } catch {
        reply = null;
      }
      if (response.ok && isPlainObject(reply) && typeof reply.id === "string") return { ok: true, id: reply.id };
      return { ok: false, code: "PROVIDER_ERROR", message: resendError(response.status, reply) };
    },
    outbox: () => [],
  };
}
