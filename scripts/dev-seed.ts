/**
 * Seeds a local development database with one organization, WABA, sender,
 * admin session, contacts, tags, groups, and catalog templates, so the API and
 * web pages can be exercised without Meta credentials.
 *
 * Usage: DATABASE_URL=postgresql://…@localhost:5432/whatsapp_gateway npx tsx scripts/dev-seed.ts
 * Prints the session cookie value and the sender ID to configure the API.
 */
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient, type Prisma } from "@prisma/client";
import { hashSessionToken } from "../src/platform/auth/session-repository.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "postgres"]);
const SESSION_DAYS = 7;
const DEV_USER_ID = "00000000-0000-4000-8000-000000000001";
/** Read by the web app's /dev-login route; git-ignored. */
const DEV_SESSION_FILE = path.resolve(process.cwd(), ".dev-session");

const CONTACTS = [
  { phoneE164: "+622100000001", name: "Budi Santoso", tags: ["VIP"], groups: ["Jakarta"] },
  { phoneE164: "+622100000002", name: "Siti Aminah", tags: ["Pelanggan Baru"], groups: ["Jakarta"] },
  { phoneE164: "+622100000003", name: "Andi Wijaya", tags: ["VIP", "Pelanggan Baru"], groups: ["Jakarta"] },
  { phoneE164: "+622200000004", name: "Dewi Lestari", tags: ["VIP"], groups: ["Bandung"] },
  { phoneE164: "+622200000005", name: "Rudi Hartono", tags: [], groups: ["Bandung"] },
  { phoneE164: "+628120000006", name: "budi prasetyo", tags: ["Pelanggan Baru"], groups: [] },
] as const;

const TEMPLATES: readonly {
  providerTemplateId: string;
  language: string;
  category: "MARKETING" | "UTILITY";
  parameterFormat: "POSITIONAL" | "NAMED";
  variables: string[];
  body: string;
}[] = [
  { providerTemplateId: "welcome_customer", language: "id", category: "UTILITY", parameterFormat: "POSITIONAL", variables: ["1"], body: "Halo {{1}}, terima kasih sudah bergabung." },
  { providerTemplateId: "welcome_customer", language: "en", category: "UTILITY", parameterFormat: "POSITIONAL", variables: ["1"], body: "Hi {{1}}, thanks for joining." },
  { providerTemplateId: "store_promo", language: "id", category: "MARKETING", parameterFormat: "NAMED", variables: ["header.store", "first_name", "discount"], body: "Hai {{first_name}}, nikmati diskon {{discount}} hari ini." },
  { providerTemplateId: "image_promo", language: "id", category: "MARKETING", parameterFormat: "POSITIONAL", variables: ["header.image", "1", "button.0"], body: "Promo baru untuk {{1}}. Lihat detailnya lewat tombol di bawah." },
];

function assertLocalDatabase(): void {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed: NODE_ENV is production.");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required.");
  if (!LOCAL_HOSTS.has(new URL(url).hostname)) throw new Error("Refusing to seed a non-local database.");
}

async function seedTaxonomy(database: PrismaClient, organizationId: string, model: "tag" | "contactGroup", names: readonly string[]) {
  const ids = new Map<string, string>();
  for (const name of names) {
    const key = name.toLocaleLowerCase("id-ID");
    const where = { organizationId_key: { organizationId, key } };
    const row = model === "tag"
      ? await database.tag.upsert({ where, create: { organizationId, name, key }, update: {} })
      : await database.contactGroup.upsert({ where, create: { organizationId, name, key }, update: {} });
    ids.set(name, row.id);
  }
  return ids;
}

async function main(): Promise<void> {
  assertLocalDatabase();
  const database = new PrismaClient();
  try {
    const organization = await database.organization.upsert({ where: { name: "Dev Organization" }, create: { name: "Dev Organization" }, update: {} });
    const organizationId = organization.id;
    const waba = await database.whatsAppBusinessAccount.upsert({
      where: { organizationId_providerAccountId: { organizationId, providerAccountId: "dev-waba" } },
      create: { organizationId, providerAccountId: "dev-waba", displayName: "Dev WABA" },
      update: {},
    });
    const sender = await database.sender.upsert({
      where: { providerPhoneNumberId: "dev-phone-number" },
      create: { organizationId, wabaId: waba.id, providerPhoneNumberId: "dev-phone-number", displayName: "Dev Sender" },
      update: {},
    });

    const tagIds = await seedTaxonomy(database, organizationId, "tag", ["VIP", "Pelanggan Baru"]);
    const groupIds = await seedTaxonomy(database, organizationId, "contactGroup", ["Jakarta", "Bandung"]);
    for (const contact of CONTACTS) {
      const row = await database.contact.upsert({
        where: { organizationId_phoneE164: { organizationId, phoneE164: contact.phoneE164 } },
        create: { organizationId, phoneE164: contact.phoneE164, name: contact.name },
        update: { name: contact.name, deletedAt: null },
      });
      for (const tag of contact.tags) {
        const tagId = tagIds.get(tag)!;
        await database.contactTag.upsert({ where: { contactId_tagId: { contactId: row.id, tagId } }, create: { contactId: row.id, tagId }, update: {} });
      }
      for (const group of contact.groups) {
        const groupId = groupIds.get(group)!;
        await database.contactGroupMember.upsert({ where: { contactId_groupId: { contactId: row.id, groupId } }, create: { contactId: row.id, groupId }, update: {} });
      }
      const hasConsent = await database.consent.findFirst({ where: { contactId: row.id, organizationId, senderId: sender.id }, select: { id: true } });
      if (!hasConsent) {
        await database.consent.create({ data: { contactId: row.id, organizationId, senderId: sender.id, status: "OPTED_IN", source: "dev-seed", scope: "marketing" } });
      }
    }

    for (const template of TEMPLATES) {
      const data = {
        name: template.providerTemplateId,
        category: template.category,
        status: "APPROVED" as const,
        parameterFormat: template.parameterFormat,
        variables: template.variables as Prisma.InputJsonValue,
        body: template.body,
      };
      await database.messageTemplate.upsert({
        where: { organizationId_providerTemplateId_language: { organizationId, providerTemplateId: template.providerTemplateId, language: template.language } },
        create: { ...data, organizationId, providerTemplateId: template.providerTemplateId, language: template.language },
        update: data,
      });
    }

    const token = randomBytes(32).toString("hex");
    await database.adminSession.create({
      data: {
        tokenHash: hashSessionToken(token),
        userId: DEV_USER_ID,
        organizationId,
        wabaId: waba.id,
        senderId: sender.id,
        roles: ["ADMIN"],
        expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1_000),
      },
    });

    await writeFile(DEV_SESSION_FILE, `${token}\n`, { encoding: "utf8", mode: 0o600 });

    process.stdout.write([
      "Seeded development data.",
      `WHATSAPP_SENDER_ID=${sender.id}`,
      `Session cookie (valid ${SESSION_DAYS} days): wgw_session=${token}`,
      `Saved to ${DEV_SESSION_FILE}; open http://localhost:3001/dev-login to sign in.`,
      "",
    ].join("\n"));
  } finally {
    await database.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
