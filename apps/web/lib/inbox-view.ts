import type { ContactPanel } from "./conversation-context-api.js";
import type { Assignee, Conversation, ConversationView, ReplyPayload, ReplyTemplate, ThreadMessage } from "./inbox-api.js";

export const MAX_REPLY_LENGTH = 4_096;

export const CONVERSATION_VIEWS: ReadonlyArray<{ value: ConversationView; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "unassigned", label: "Belum ditangani" },
  { value: "mine", label: "Milik saya" },
  { value: "waiting", label: "Menunggu balasan" },
  { value: "resolved", label: "Selesai" },
];

export function ownerText(assignee: Assignee | null, memberId: string | null): string {
  if (!assignee) return "Belum ada yang menangani";
  if (assignee.id === memberId) return "Ditangani Anda";
  return `Ditangani ${assignee.name ?? "anggota tim"}`;
}

export function conversationTitle({ contact, profileName }: Pick<Conversation, "contact" | "profileName">): string {
  return contact?.name ?? profileName ?? contact?.phoneE164 ?? "Tanpa nama";
}

const KIND_LABELS: Readonly<Record<string, string>> = { IMAGE: "Gambar", VIDEO: "Video", AUDIO: "Pesan suara", DOCUMENT: "Dokumen", STICKER: "Stiker", TEMPLATE: "Template" };
const TYPE_LABELS: Readonly<Record<string, string>> = { location: "Lokasi", contacts: "Kartu kontak", reaction: "Reaksi", system: "Pemberitahuan WhatsApp", order: "Pesanan" };

/** What a message is, when it is more than text; null for plain text. */
export function kindLabel(message: Pick<ThreadMessage, "kind" | "providerType" | "media" | "templateName">): string | null {
  if (!message.kind || message.kind === "TEXT" || message.kind === "NOTE") return null;
  if (message.kind === "UNSUPPORTED") return TYPE_LABELS[message.providerType ?? ""] ?? "Jenis pesan ini belum didukung";
  const label = KIND_LABELS[message.kind] ?? message.kind;
  const detail = message.media?.fileName ?? (message.kind === "TEMPLATE" ? message.templateName : undefined);
  return detail ? `${label}: ${detail}` : label;
}

export function previewText({ lastMessage }: Pick<Conversation, "lastMessage">): string {
  if (!lastMessage) return "";
  const content = lastMessage.text ?? kindLabel(lastMessage) ?? "";
  return `${lastMessage.direction === "OUTBOUND" ? "Tim: " : ""}${content}`;
}

const STATUS_LABELS: Readonly<Record<string, string>> = {
  QUEUED: "Menunggu dikirim",
  RETRYABLE: "Menunggu dikirim",
  SENDING: "Sedang dikirim",
  SENT: "Terkirim",
  DELIVERED: "Diterima",
  READ: "Dibaca",
  UNKNOWN: "Belum pasti terkirim",
  FAILED: "Gagal",
};

export function statusLabel(status: string | undefined): string {
  return status ? STATUS_LABELS[status] ?? status : "";
}

const dateText = (value: string): string => new Date(value).toLocaleDateString("id-ID", { dateStyle: "medium" });

/** Consent as the panel shows it; agents can read it but not change it. */
export function consentText(consent: ContactPanel["consent"]): string {
  if (!consent) return "Belum ada persetujuan";
  const since = `sejak ${dateText(consent.recordedAt)}`;
  return consent.status === "OPTED_IN" ? `Setuju menerima pesan ${since}` : `Berhenti berlangganan ${since}`;
}

export function campaignStatusText(status: string | null): string {
  if (status === null) return "Belum dikirim";
  if (status === "CANCELLED") return "Dibatalkan";
  return statusLabel(status);
}

/** Reasons by gateway code or Meta error code, each with what the agent can do. */
const FAILURES: Readonly<Record<string, string>> = {
  WINDOW_CLOSED: "Sudah lebih dari 24 jam sejak pesan terakhir peserta. Kirim template yang disetujui.",
  EXPIRED: "Balasan terlalu lama menunggu, jadi tidak dikirim. Kirim ulang jika masih perlu.",
  NO_PHONE_NUMBER: "WhatsApp tidak membagikan nomor peserta ini, jadi belum bisa dibalas dari sini.",
  OPTED_OUT: "Peserta ini meminta berhenti menerima pesan, jadi template tidak bisa dikirim.",
  NO_MARKETING_CONSENT: "Peserta ini belum menyetujui pesan promosi. Pilih template jenis utilitas.",
  TEMPLATE_UNAVAILABLE: "Template ini tidak bisa dipakai lagi. Pilih template lain.",
  SENDER_UNAVAILABLE: "Nomor WhatsApp untuk percakapan ini tidak aktif. Hubungi administrator.",
  RATE_LIMITED: "WhatsApp sedang membatasi jumlah pesan. Coba lagi beberapa menit lagi.",
  REJECTED: "WhatsApp menolak pesan ini. Coba lagi; jika berulang, hubungi administrator.",
  "131047": "Sudah lebih dari 24 jam sejak pesan terakhir peserta. Kirim template yang disetujui.",
  "131026": "Pesan tidak bisa diterima. Nomornya mungkin tidak memakai WhatsApp atau aplikasinya perlu diperbarui.",
  "131030": "Nomor ini belum ada di daftar penerima uji di Meta. Hubungi administrator.",
  "131021": "Nomor peserta sama dengan nomor pengirim.",
  "131049": "WhatsApp menahan pesan promosi ini. Tunggu minimal 24 jam sebelum mencoba lagi.",
  "131050": "Peserta ini menolak pesan promosi di WhatsApp. Jangan dikirim ulang.",
  "131031": "Akun WhatsApp Business sedang dikunci Meta. Hubungi administrator.",
  "368": "Akun WhatsApp Business sedang dibatasi Meta. Hubungi administrator.",
  "131042": "Ada masalah pembayaran di akun Meta. Hubungi administrator.",
  "131048": "Nomor pengirim dibatasi karena banyak diblokir atau dilaporkan. Hubungi administrator.",
  "190": "Token akses Meta sudah tidak berlaku. Hubungi administrator.",
  "132000": "Jumlah isian template tidak sesuai. Hubungi administrator untuk menyinkronkan template.",
  "132001": "Template tidak ditemukan atau belum disetujui. Pilih template lain.",
  "132012": "Format isian template tidak sesuai. Periksa isiannya.",
  "132015": "Template dijeda Meta karena kualitasnya. Pilih template lain.",
  "132016": "Template dinonaktifkan Meta. Pilih template lain.",
};

export function failureText(code: string | null | undefined): string | null {
  return code ? FAILURES[code] ?? `WhatsApp menolak pesan ini (kode ${code}). Hubungi administrator.` : null;
}

/** Text under an outbound message; campaign messages keep Meta's own reason. */
export function failureOf(message: ThreadMessage): string | null {
  if (message.status === "UNKNOWN" && message.author) return "Koneksi ke WhatsApp terputus saat mengirim. Tanyakan ke peserta sebelum mengirim ulang.";
  if (message.status !== "FAILED") return null;
  return message.author ? failureText(message.failureCode ?? "REJECTED") : message.failureReason ?? "Pesan campaign gagal terkirim.";
}

/** Joins pages and refreshes: newer copies replace older ones. Returns oldest first. */
export function mergeMessages(current: readonly ThreadMessage[], incoming: readonly ThreadMessage[]): readonly ThreadMessage[] {
  const byId = new Map([...current, ...incoming].map((message) => [message.id, message]));
  return [...byId.values()].sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt) || (left.id < right.id ? -1 : 1));
}

export function remainingText(remainingMs: number): string {
  if (remainingMs <= 0) return "Waktu balas bebas sudah habis.";
  const minutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(minutes / 60);
  return `Bisa membalas bebas ${hours > 0 ? `${hours} jam ` : ""}${minutes % 60 > 0 || hours === 0 ? `${minutes % 60} menit ` : ""}lagi.`;
}

export function templateText(template: ReplyTemplate, variables: Readonly<Record<string, string>>): string | null {
  if (template.body === undefined) return null;
  return template.body.replace(/{{\s*(\w+)\s*}}/g, (placeholder, name: string) => variables[name]?.trim() || placeholder);
}

export function replyFromText(body: string): ReplyPayload | null {
  const text = body.trim();
  return text && text.length <= MAX_REPLY_LENGTH ? { kind: "text", body: text } : null;
}

export function replyFromTemplate(template: ReplyTemplate | undefined, variables: Readonly<Record<string, string>>): ReplyPayload | null {
  if (!template || template.variables.some((name) => !variables[name]?.trim())) return null;
  return {
    kind: "template",
    templateId: template.providerTemplateId,
    language: template.language,
    variables: Object.fromEntries(template.variables.map((name) => [name, variables[name]!.trim()])),
  };
}

/** Keeps one key per distinct message, so that a retry or double click sends it once. */
export function createReplyKeys(newKey: () => string = () => crypto.randomUUID()) {
  let pending: { content: string; key: string } | null = null;
  return {
    keyFor(message: ReplyPayload): string {
      const content = JSON.stringify(message);
      if (pending?.content !== content) pending = { content, key: newKey() };
      return pending.key;
    },
    /** After an accepted reply, the same text is a new message. */
    accepted(): void { pending = null; },
  };
}
