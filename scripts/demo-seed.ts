/**
 * Fills a local database with fictional demo data for showing the web app: participants, templates,
 * finished campaigns with delivery results, and conversations with owners. Nothing is sent to WhatsApp.
 * Never run the worker against a database seeded this way: the phone numbers are made up.
 *
 * Usage: run `npm run db:seed:dev` first, then
 *   DATABASE_URL=postgresql://…@localhost:5432/whatsapp_gateway_demo npx tsx scripts/demo-seed.ts
 * Running it again replaces the earlier demo campaigns and conversations.
 */
import { randomUUID } from "node:crypto";
import { PrismaClient, type MessageSendStatus, type Prisma, type ReplyStatus } from "@prisma/client";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "postgres"]);
/** The development session's user; as a member the inbox shows "Ditangani Anda". */
const DEV_USER_ID = "00000000-0000-4000-8000-000000000001";
const HOUR = 60 * 60 * 1_000;
const DEV_SEED_PHONES = ["+622100000001", "+622100000002", "+622100000003", "+622200000004", "+622200000005", "+628120000006"];
const DAY = 24 * HOUR;

const FIRST_NAMES = ["Agus", "Bayu", "Citra", "Dimas", "Eka", "Fajar", "Gita", "Hendra", "Indah", "Joko", "Kartika", "Lukman", "Maya", "Nanda", "Oki", "Putri", "Rahmat", "Sari", "Taufik", "Utami", "Wahyu", "Yuni", "Zainal", "Ayu", "Bima", "Dina", "Fitri", "Gilang", "Hana", "Irfan", "Laras", "Mega", "Nur", "Rizky", "Tari", "Yoga"];
const LAST_NAMES = ["Pratama", "Saputra", "Lestari", "Nugroho", "Wulandari", "Hidayat", "Permata", "Kurniawan", "Anggraini", "Setiawan", "Maharani", "Ramadhan"];
const TAGS = ["Angkatan 2026-I", "Angkatan 2026-II", "Alumni", "Narasumber"];
const GROUPS = ["Pelatihan Teknis", "Pelatihan Fungsional", "Pelatihan Kepemimpinan"];

const TEMPLATES = [
  { id: "undangan_pelatihan", category: "UTILITY", variables: ["1", "2", "3"], body: "Yth. {{1}}, Anda terdaftar sebagai peserta {{2}} yang dimulai {{3}}. Balas YA untuk konfirmasi kehadiran." },
  { id: "pengingat_jadwal", category: "UTILITY", variables: ["1", "2"], body: "Halo {{1}}, pengingat: sesi {{2}} dimulai besok pukul 08.00 WIB. Mohon hadir 15 menit lebih awal." },
  { id: "info_sertifikat", category: "UTILITY", variables: ["1"], body: "Selamat {{1}}, sertifikat pelatihan Anda sudah dapat diunduh di portal pembelajaran." },
  { id: "survei_kepuasan", category: "MARKETING", variables: ["1"], body: "Halo {{1}}, bantu kami meningkatkan kualitas pelatihan dengan mengisi survei singkat ini." },
] as const;

type Contact = { id: string; name: string; phoneE164: string };

function assertLocalDatabase(): void {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed: NODE_ENV is production.");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required.");
  const parsed = new URL(url);
  if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.searchParams.has("host")) throw new Error("Refusing to seed a non-local database.");
  // It replaces campaigns and conversations, so it runs only on a database made for the demo.
  if (!decodeURIComponent(parsed.pathname).slice(1).includes("demo")) throw new Error("Refusing to seed: the database name must contain \"demo\", for example whatsapp_gateway_demo.");
}

async function taxonomy(database: PrismaClient, organizationId: string, model: "tag" | "contactGroup", names: readonly string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const where = { organizationId_key: { organizationId, key: name.toLocaleLowerCase("id-ID") } };
    const create = { organizationId, name, key: name.toLocaleLowerCase("id-ID") };
    const row = model === "tag" ? await database.tag.upsert({ where, create, update: {} }) : await database.contactGroup.upsert({ where, create, update: {} });
    ids.push(row.id);
  }
  return ids;
}

async function seedParticipants(database: PrismaClient, organizationId: string, senderId: string): Promise<Contact[]> {
  const tagIds = await taxonomy(database, organizationId, "tag", TAGS);
  const groupIds = await taxonomy(database, organizationId, "contactGroup", GROUPS);
  const contacts: Contact[] = [];
  for (const [index, first] of FIRST_NAMES.entries()) {
    const name = `${first} ${LAST_NAMES[index % LAST_NAMES.length]}`;
    const phoneE164 = `+6281100000${String(index + 10).padStart(3, "0")}`;
    const row = await database.contact.upsert({
      where: { organizationId_phoneE164: { organizationId, phoneE164 } },
      create: { organizationId, phoneE164, name },
      update: { name, deletedAt: null },
    });
    contacts.push({ id: row.id, name, phoneE164 });
    const tagId = tagIds[index % 2]!;
    await database.contactTag.upsert({ where: { contactId_tagId: { contactId: row.id, tagId } }, create: { contactId: row.id, tagId }, update: {} });
    if (index % 5 === 0) await database.contactTag.upsert({ where: { contactId_tagId: { contactId: row.id, tagId: tagIds[2]! } }, create: { contactId: row.id, tagId: tagIds[2]! }, update: {} });
    const groupId = groupIds[index % groupIds.length]!;
    await database.contactGroupMember.upsert({ where: { contactId_groupId: { contactId: row.id, groupId } }, create: { contactId: row.id, groupId }, update: {} });
    await database.consent.deleteMany({ where: { contactId: row.id, source: "demo-seed" } });
    // Two participants opted out, so the demo shows suppression.
    const status = index === 7 || index === 23 ? "OPTED_OUT" : "OPTED_IN";
    await database.consent.create({ data: { contactId: row.id, organizationId, senderId, status, source: "demo-seed", scope: status === "OPTED_OUT" ? "all" : "marketing" } });
  }
  return contacts;
}

async function seedTemplates(database: PrismaClient, organizationId: string): Promise<void> {
  for (const template of TEMPLATES) {
    const data = { name: template.id, category: template.category, status: "APPROVED" as const, parameterFormat: "POSITIONAL" as const, variables: [...template.variables], body: template.body };
    await database.messageTemplate.upsert({
      where: { organizationId_providerTemplateId_language: { organizationId, providerTemplateId: template.id, language: "id" } },
      create: { ...data, organizationId, providerTemplateId: template.id, language: "id" },
      update: data,
    });
  }
}

async function seedTeam(database: PrismaClient, organizationId: string): Promise<string[]> {
  const members = [
    { id: DEV_USER_ID, email: "admin.demo@example.com", name: "Admin Demo", role: "ADMIN" as const },
    { id: "00000000-0000-4000-8000-000000000002", email: "rina.agen@example.com", name: "Rina (Layanan Peserta)", role: "AGENT" as const },
    { id: "00000000-0000-4000-8000-000000000003", email: "dodi.agen@example.com", name: "Dodi (Layanan Peserta)", role: "AGENT" as const },
    { id: "00000000-0000-4000-8000-000000000004", email: "analis.demo@example.com", name: "Analis Demo", role: "ANALYST" as const },
  ];
  for (const member of members) {
    const data = { organizationId, email: member.email, name: member.name, role: member.role, googleSubject: `demo-${member.id}`, lastSignInAt: new Date(Date.now() - 2 * HOUR), deactivatedAt: null };
    await database.teamMember.upsert({ where: { id: member.id }, create: { id: member.id, ...data }, update: data });
  }
  return members.map(({ id }) => id);
}

/** Outcome of the n-th recipient: most delivered or read, a few failed, two skipped for opt-out. */
function outcomeFor(index: number, contact: Contact): { status: MessageSendStatus; failureClass?: string; errorReason?: string } {
  if (contact.name.startsWith("Hendra") || contact.name.startsWith("Wahyu")) return { status: "FAILED", failureClass: "POLICY_CONSENT", errorReason: "Penerima tidak memberi persetujuan" };
  if (index % 11 === 4) return { status: "FAILED", failureClass: "PERMANENT", errorReason: "131026: Pesan tidak dapat diterima" };
  if (index % 3 === 0) return { status: "DELIVERED" };
  if (index % 7 === 1) return { status: "SENT" };
  return { status: "READ" };
}

async function seedCampaigns(database: PrismaClient, organizationId: string, senderId: string, contacts: Contact[]): Promise<void> {
  const finished = [
    { name: "Undangan Pelatihan Teknis Angkatan 2026-I", template: "undangan_pelatihan", daysAgo: 9, take: 30, values: ["Pelatihan Teknis Pengelolaan Data", "Senin, 9 Februari 2026"] },
    { name: "Pengingat Jadwal Sesi Pembukaan", template: "pengingat_jadwal", daysAgo: 3, take: 34, values: ["Pembukaan Pelatihan Fungsional"] },
    { name: "Informasi Sertifikat Alumni", template: "info_sertifikat", daysAgo: 1, take: 18, values: [] },
  ];
  for (const plan of finished) {
    const sentAt = new Date(Date.now() - plan.daysAgo * DAY);
    const variables = Object.fromEntries(["2", "3"].slice(0, plan.values.length).map((key, index) => [key, plan.values[index]!]));
    const campaign = await database.campaign.create({
      data: {
        organizationId, senderId, name: plan.name, state: "COMPLETED", approved: true, queuedRecipientCount: plan.take, createdAt: new Date(sentAt.getTime() - HOUR),
        message: { kind: "template", templateId: plan.template, language: "id", parameterFormat: "POSITIONAL", variables: { "1": { field: "name", fallback: "Peserta" }, ...variables } },
        audience: { source: "contacts", ids: contacts.slice(0, plan.take).map(({ id }) => id) },
      },
    });
    for (const [index, contact] of contacts.slice(0, plan.take).entries()) {
      const recipient = await database.campaignRecipient.create({ data: { campaignId: campaign.id, recipientId: contact.id, phoneE164: contact.phoneE164, variables: { "1": contact.name }, createdAt: sentAt } });
      const outcome = outcomeFor(index, contact);
      const providerMessageId = outcome.status === "FAILED" && outcome.failureClass === "POLICY_CONSENT" ? null : `wamid.demo-${randomUUID()}`;
      await database.messageSendOutcome.create({
        data: {
          idempotencyKey: `demo:${campaign.id}:${recipient.id}`, campaignId: campaign.id, organizationId, recipientSnapshotId: recipient.id, recipientId: contact.id,
          status: outcome.status, providerMessageId, providerStatusAt: new Date(sentAt.getTime() + 5 * 60_000),
          failureClass: outcome.failureClass ?? null, errorReason: outcome.errorReason ?? null, createdAt: new Date(sentAt.getTime() + index * 1_000),
        },
      });
      if (providerMessageId && index % 4 === 0) {
        await database.campaignReply.create({ data: { organizationId, campaignId: campaign.id, recipientSnapshotId: recipient.id, outboundProviderMessageId: providerMessageId, providerReplyId: `wamid.demo-reply-${randomUUID()}`, occurredAt: new Date(sentAt.getTime() + 2 * HOUR) } });
      }
    }
  }
  const surveyMessage = { kind: "template", templateId: "survei_kepuasan", language: "id", parameterFormat: "POSITIONAL", variables: { "1": { field: "name", fallback: "Peserta" } } };
  // A draft, not a scheduled campaign: a worker started by mistake must find nothing to send.
  await database.campaign.create({ data: { organizationId, senderId, name: "Survei Kepuasan Pelatihan Fungsional", state: "DRAFT", message: surveyMessage, audience: { source: "contacts", ids: contacts.map(({ id }) => id) } } });
  await database.campaign.create({ data: { organizationId, senderId, name: "Draf: Undangan Pelatihan Kepemimpinan", state: "DRAFT", message: { ...surveyMessage, templateId: "undangan_pelatihan" }, audience: { source: "contacts", ids: contacts.slice(0, 12).map(({ id }) => id) } } });
}

type Line = { from: "peserta" | "tim"; text: string; minutesAgo: number; status?: ReplyStatus };

const CONVERSATIONS: ReadonlyArray<{ contact: number; assignee?: number; resolved?: boolean; unread: number; lines: Line[] }> = [
  { contact: 0, unread: 2, lines: [
    { from: "peserta", text: "Selamat pagi, saya ingin konfirmasi kehadiran untuk pelatihan teknis.", minutesAgo: 42 },
    { from: "peserta", text: "Apakah peserta perlu membawa laptop sendiri?", minutesAgo: 40 },
  ] },
  { contact: 3, assignee: 0, unread: 0, lines: [
    { from: "peserta", text: "Mohon info lokasi ruang kelas untuk sesi pembukaan.", minutesAgo: 180 },
    { from: "tim", text: "Selamat siang, sesi pembukaan di Aula Utama lantai 2. Registrasi mulai pukul 07.30 WIB.", minutesAgo: 170, status: "READ" },
    { from: "peserta", text: "Baik, terima kasih atas informasinya.", minutesAgo: 160 },
  ] },
  { contact: 5, assignee: 1, unread: 1, lines: [
    { from: "peserta", text: "Saya belum menerima tautan materi pra-pelatihan.", minutesAgo: 25 },
  ] },
  { contact: 9, assignee: 2, unread: 0, lines: [
    { from: "peserta", text: "Apakah sertifikat bisa dikirim dalam bentuk PDF?", minutesAgo: 60 * 26 },
    { from: "tim", text: "Bisa, sertifikat dapat diunduh di portal pembelajaran setelah survei diisi.", minutesAgo: 60 * 25, status: "DELIVERED" },
  ] },
  { contact: 12, assignee: 0, resolved: true, unread: 0, lines: [
    { from: "peserta", text: "YA, saya hadir.", minutesAgo: 60 * 50 },
    { from: "tim", text: "Terima kasih, kehadiran Anda sudah kami catat.", minutesAgo: 60 * 49, status: "READ" },
  ] },
  { contact: 16, unread: 1, lines: [
    { from: "peserta", text: "Izin bertanya, apakah ada fasilitas penginapan untuk peserta dari luar kota?", minutesAgo: 8 },
  ] },
  { contact: 20, assignee: 1, resolved: true, unread: 0, lines: [
    { from: "peserta", text: "Jadwal sesi kedua dipindah ke hari apa?", minutesAgo: 60 * 72 },
    { from: "tim", text: "Sesi kedua dipindah ke Kamis pukul 09.00 WIB. Terima kasih.", minutesAgo: 60 * 71, status: "READ" },
  ] },
];

async function seedConversations(database: PrismaClient, organizationId: string, senderId: string, contacts: Contact[], members: string[]): Promise<void> {
  const agents = [members[0]!, members[1]!, members[2]!];
  for (const plan of CONVERSATIONS) {
    const contact = contacts[plan.contact]!;
    const at = (line: Line) => new Date(Date.now() - line.minutesAgo * 60_000);
    const inbound = plan.lines.filter(({ from }) => from === "peserta");
    const lastReply = plan.lines.filter(({ from }) => from === "tim").at(-1);
    const lastInbound = inbound.at(-1)!;
    const isWaiting = !lastReply || lastReply.minutesAgo > lastInbound.minutesAgo;
    const firstUnanswered = inbound.find((line) => !lastReply || line.minutesAgo < lastReply.minutesAgo);
    const conversation = await database.conversation.create({
      data: {
        organizationId, senderId, contactId: contact.id, profileName: contact.name,
        lastMessageAt: at(plan.lines.at(-1)!), lastInboundAt: at(lastInbound),
        inboundCount: inbound.length, readCount: inbound.length - plan.unread,
        assigneeId: plan.assignee === undefined ? null : agents[plan.assignee]!,
        resolvedAt: plan.resolved ? new Date(Date.now() - 60 * 60_000) : null,
        waitingSince: isWaiting && !plan.resolved && firstUnanswered ? at(firstUnanswered) : null,
      },
    });
    for (const line of plan.lines) {
      if (line.from === "peserta") {
        await database.conversationMessage.create({ data: { conversationId: conversation.id, organizationId, providerMessageId: `wamid.demo-in-${randomUUID()}`, kind: "TEXT", providerType: "text", text: line.text, occurredAt: at(line) } });
      } else {
        const message: Prisma.InputJsonObject = { kind: "text", body: line.text };
        await database.conversationReply.create({
          data: { conversationId: conversation.id, organizationId, key: randomUUID(), authorId: agents[plan.assignee ?? 0]!, message, text: line.text, status: line.status ?? "SENT", providerMessageId: `wamid.demo-out-${randomUUID()}`, createdAt: at(line) },
        });
      }
    }
  }
}

async function main(): Promise<void> {
  assertLocalDatabase();
  const database = new PrismaClient();
  try {
    const organization = await database.organization.findUnique({ where: { name: "Dev Organization" } });
    if (!organization) throw new Error("Run npm run db:seed:dev first.");
    const organizationId = organization.id;
    const sender = await database.sender.findUniqueOrThrow({ where: { providerPhoneNumberId: "dev-phone-number" } });
    await database.sender.update({ where: { id: sender.id }, data: { displayName: "Layanan Peserta Pelatihan" } });

    // Replaces the previous demo run; the participants are updated in place.
    await database.conversation.deleteMany({ where: { organizationId } });
    await database.messageSendOutcome.deleteMany({ where: { organizationId } });
    await database.campaign.deleteMany({ where: { organizationId } });

    // The development seed's shop examples do not fit a training demo.
    await database.messageTemplate.deleteMany({ where: { organizationId, providerTemplateId: { in: ["welcome_customer", "store_promo", "image_promo"] } } });
    await database.contact.updateMany({ where: { organizationId, phoneE164: { in: DEV_SEED_PHONES } }, data: { deletedAt: new Date() } });
    await database.tag.deleteMany({ where: { organizationId, key: { in: ["vip", "pelanggan baru"] } } });
    await database.contactGroup.deleteMany({ where: { organizationId, key: { in: ["jakarta", "bandung"] } } });

    const contacts = await seedParticipants(database, organizationId, sender.id);
    await seedTemplates(database, organizationId);
    const members = await seedTeam(database, organizationId);
    await seedCampaigns(database, organizationId, sender.id, contacts);
    await seedConversations(database, organizationId, sender.id, contacts, members);
    process.stdout.write(`Seeded demo data: ${contacts.length} participants, ${TEMPLATES.length} templates, 5 campaigns, ${CONVERSATIONS.length} conversations.\n`);
  } finally {
    await database.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
