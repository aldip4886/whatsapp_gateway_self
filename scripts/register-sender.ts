/**
 * Registers the real Meta phone number as the gateway's sender.
 *
 * Reads WHATSAPP_ACCESS_TOKEN, WHATSAPP_API_VERSION, WHATSAPP_BUSINESS_ACCOUNT_ID,
 * WHATSAPP_PHONE_NUMBER_ID and DATABASE_URL from the environment, plus
 * ORGANIZATION_NAME (the gateway organization that owns the number).
 * Meta must confirm the number belongs to the business account before anything
 * is written. Safe to run again: it updates the same rows.
 *
 * Usage: npm run sender:register
 * Prints WHATSAPP_SENDER_ID to put in .env.
 */
import { PrismaClient } from "@prisma/client";
import { findBusinessPhoneNumber } from "../src/adapters/whatsapp/meta-phone-numbers.js";
import { PrismaSenderRegistry } from "../src/adapters/database/sender-repository.js";
import { registerSender } from "../src/modules/whatsapp/application/sender-registration.js";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

async function main(): Promise<void> {
  const accessToken = required("WHATSAPP_ACCESS_TOKEN");
  const apiVersion = required("WHATSAPP_API_VERSION");
  required("DATABASE_URL");
  const database = new PrismaClient();
  try {
    const result = await registerSender(
      {
        organizationName: required("ORGANIZATION_NAME"),
        businessAccountId: required("WHATSAPP_BUSINESS_ACCOUNT_ID"),
        phoneNumberId: required("WHATSAPP_PHONE_NUMBER_ID"),
      },
      {
        lookup: (request) => findBusinessPhoneNumber({ accessToken, apiVersion, ...request }),
        registry: new PrismaSenderRegistry(database),
      },
    );
    process.stdout.write(`Meta confirmed ${result.phone.displayPhoneNumber} (${result.phone.verifiedName || "no verified name"}).\n`);
    process.stdout.write(`WHATSAPP_SENDER_ID=${result.senderId}\n`);
    if (result.otherActiveSenders.length > 0) {
      const list = result.otherActiveSenders.map((sender) => `${sender.id} (${sender.providerPhoneNumberId})`).join(", ");
      process.stdout.write(`Warning: this organization has other active senders: ${list}. The deployment expects one active sender.\n`);
    }
  } finally {
    await database.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
