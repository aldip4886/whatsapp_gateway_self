/**
 * Invites an administrator, or makes an existing member one. Use it for the
 * first administrator and to regain access when no administrator can sign in.
 *
 * Reads DATABASE_URL, ORGANIZATION_NAME (an existing gateway organization) and
 * ADMIN_EMAIL from the environment. The person then signs in with the Google
 * account of that address.
 *
 * Usage: npm run admin:create
 */
import { PrismaClient } from "@prisma/client";
import { PrismaTeamRepository } from "../src/adapters/database/team-repository.js";
import { normalizeEmail } from "../src/modules/team/domain/member.js";

const ACTOR = "operator-command";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

async function main(): Promise<void> {
  required("DATABASE_URL");
  const email = normalizeEmail(required("ADMIN_EMAIL"));
  const name = required("ORGANIZATION_NAME");
  const database = new PrismaClient();
  try {
    const organization = await database.organization.findUnique({ where: { name }, select: { id: true } });
    if (!organization) throw new Error(`Organization "${name}" was not found. Run npm run sender:register first.`);
    const organizationId = organization.id;
    const team = new PrismaTeamRepository(database);
    const invited = await team.invite({ organizationId, email, role: "ADMIN", actorId: ACTOR });
    if (invited.kind === "invited") {
      process.stdout.write(`${email} is invited as an administrator and can now sign in with Google.\n`);
      return;
    }
    const member = (await team.list(organizationId)).find((candidate) => candidate.email === email);
    if (!member) throw new Error(`${email} belongs to another organization.`);
    await team.changeRole({ organizationId, memberId: member.id, role: "ADMIN", actorId: ACTOR });
    process.stdout.write(`${email} is an administrator.\n`);
  } finally {
    await database.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
