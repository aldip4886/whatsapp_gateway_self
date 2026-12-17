import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaSignInStore } from "../../src/adapters/database/sign-in-store.js";
import { PrismaTeamRepository } from "../../src/adapters/database/team-repository.js";
import type { MemberRole } from "../../src/modules/team/domain/member.js";
import { PrismaSessionStore } from "../../src/platform/auth/session-repository.js";
import { SessionAuthenticator } from "../../src/platform/auth/session.js";
import { hashSessionToken } from "../../src/platform/auth/session-repository.js";

/** Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://... npm test */
const url = process.env.TEST_DATABASE_URL;
const now = new Date();
const expiresAt = new Date(now.getTime() + 60_000);

describe.skipIf(!url)("team accounts on PostgreSQL", () => {
  let database: PrismaClient;
  let team: PrismaTeamRepository;
  let signIn: PrismaSignInStore;
  let organizationId: string;
  let senderId: string;

  beforeAll(() => {
    database = new PrismaClient({ datasourceUrl: url! });
    team = new PrismaTeamRepository(database);
    signIn = new PrismaSignInStore(database);
  });
  afterAll(async () => { await database.$disconnect(); });
  beforeEach(async () => {
    organizationId = (await database.organization.create({ data: { name: randomUUID() } })).id;
    const waba = await database.whatsAppBusinessAccount.create({ data: { organizationId, providerAccountId: randomUUID() } });
    senderId = (await database.sender.create({ data: { organizationId, wabaId: waba.id, providerPhoneNumberId: randomUUID() } })).id;
  });

  const email = () => `${randomUUID()}@example.com`;
  async function invite(address: string, role: MemberRole = "AGENT") {
    const result = await team.invite({ organizationId, email: address, role, actorId: "admin" });
    if (result.kind !== "invited") throw new Error(result.kind);
    return result.member;
  }
  async function open(address: string, subject = `google-${address}`) {
    const token = randomUUID();
    const result = await signIn.openSession({ identity: { subject, email: address, emailVerified: true, name: "Ani" }, tokenHash: hashSessionToken(token), now, expiresAt });
    return { token, result };
  }
  const authenticate = (token: string) =>
    new SessionAuthenticator(new PrismaSessionStore(database)).authenticate(new Request("http://localhost", { headers: { cookie: `wgw_session=${token}` } }));
  const change = (memberId: string) => ({ organizationId, memberId, actorId: "admin" });
  const audits = async () => (await database.auditLog.findMany({ where: { organizationId }, orderBy: { createdAt: "asc" } })).map(({ type }) => type);

  it("opens a session with the member's role for an invited account", async () => {
    const address = email();
    const member = await invite(address, "CAMPAIGN_MANAGER");
    expect(member).toMatchObject({ status: "INVITED", email: address, name: null });

    const { token, result } = await open(address.toUpperCase());

    expect(result).toEqual({ kind: "opened" });
    await expect(authenticate(token)).resolves.toEqual({ userId: member.id, organizationId, wabaId: expect.any(String), senderId, roles: ["CAMPAIGN_MANAGER"] });
    expect(await team.list(organizationId)).toMatchObject([{ status: "ACTIVE", name: "Ani", lastSignInAt: now }]);
    expect(await audits()).toEqual(["team.member.invited", "team.member.signed-in"]);
  });

  it("refuses an account without an invitation", async () => {
    await expect(open(email())).resolves.toMatchObject({ result: { kind: "refused", reason: "not_invited" } });
  });

  it("recognizes a linked member by Google's ID, not by email", async () => {
    const address = email();
    await invite(address);
    await open(address, "subject-" + address);

    expect((await open(email(), "subject-" + address)).result).toEqual({ kind: "opened" });
    expect((await open(address, "someone-else-" + address)).result).toEqual({ kind: "refused", reason: "not_invited" });
  });

  it("applies a role change to sessions that are already open", async () => {
    const address = email();
    const member = await invite(address);
    const { token } = await open(address);

    await expect(team.changeRole({ ...change(member.id), role: "ANALYST" })).resolves.toMatchObject({ kind: "changed", member: { role: "ANALYST" } });

    await expect(authenticate(token)).resolves.toMatchObject({ roles: ["ANALYST"] });
    expect(await audits()).toContain("team.member.role-changed");
  });

  it("revokes every session at once when a member is deactivated, and refuses a new one", async () => {
    const address = email();
    const member = await invite(address);
    const sessions = [await open(address), await open(address)];

    await expect(team.deactivate(change(member.id))).resolves.toMatchObject({ kind: "changed", member: { status: "DEACTIVATED" } });

    for (const { token } of sessions) await expect(authenticate(token)).rejects.toThrow("Authentication failed");
    expect((await open(address)).result).toEqual({ kind: "refused", reason: "deactivated" });
    expect(await audits()).toContain("team.member.deactivated");
    await expect(team.changeRole({ ...change(member.id), role: "ADMIN" })).resolves.toEqual({ kind: "not_found" });
  });

  it("leaves no usable session when a sign-in and a deactivation happen together", async () => {
    for (let round = 0; round < 15; round += 1) {
      const address = email();
      const member = await invite(address);
      await open(address);
      const [{ token }] = await Promise.all([open(address), team.deactivate(change(member.id))]);
      await expect(authenticate(token)).rejects.toThrow("Authentication failed");
    }
  });

  it("invites a deactivated member again, linking whichever account signs in next", async () => {
    const address = email();
    const member = await invite(address);
    await open(address, "old-" + address);
    await team.deactivate(change(member.id));

    expect(await invite(address, "ANALYST")).toMatchObject({ id: member.id, status: "INVITED", role: "ANALYST" });
    expect((await open(address, "new-" + address)).result).toEqual({ kind: "opened" });
    await expect(team.invite({ organizationId, email: address, role: "AGENT", actorId: "admin" })).resolves.toEqual({ kind: "exists" });
  });

  describe("the last active administrator", () => {
    async function admin() {
      const address = email();
      const member = await invite(address, "ADMIN");
      await open(address);
      return member;
    }

    it("cannot be demoted or deactivated, even while another invitation is open", async () => {
      const only = await admin();
      const pending = await invite(email(), "ADMIN");
      await expect(team.changeRole({ ...change(only.id), role: "AGENT" })).resolves.toEqual({ kind: "last_admin" });
      await expect(team.deactivate(change(only.id))).resolves.toEqual({ kind: "last_admin" });
      await expect(team.changeRole({ ...change(only.id), role: "ADMIN" })).resolves.toMatchObject({ kind: "changed" });
      await expect(team.deactivate(change(pending.id))).resolves.toMatchObject({ kind: "changed" });
    });

    it("remains when two administrators remove each other at the same time", async () => {
      for (let round = 0; round < 10; round += 1) {
        organizationId = (await database.organization.create({ data: { name: randomUUID() } })).id;
        const waba = await database.whatsAppBusinessAccount.create({ data: { organizationId, providerAccountId: randomUUID() } });
        await database.sender.create({ data: { organizationId, wabaId: waba.id, providerPhoneNumberId: randomUUID() } });
        const [first, second] = [await admin(), await admin()];
        const results = await Promise.all([team.deactivate(change(first.id)), team.changeRole({ ...change(second.id), role: "AGENT" })]);
        expect(results.map(({ kind }) => kind).sort()).toEqual(["changed", "last_admin"]);
      }
    });
  });

  it("does not touch members of another organization", async () => {
    const member = await invite(email());
    const elsewhere = { organizationId: randomUUID(), memberId: member.id, actorId: "admin" };
    await expect(team.changeRole({ ...elsewhere, role: "ADMIN" })).resolves.toEqual({ kind: "not_found" });
    await expect(team.deactivate(elsewhere)).resolves.toEqual({ kind: "not_found" });
    await expect(team.find(elsewhere.organizationId, member.id)).resolves.toBeNull();
  });

  it("refuses to open a session without an active sender", async () => {
    const address = email();
    await invite(address);
    await database.sender.update({ where: { id: senderId }, data: { isActive: false } });
    expect((await open(address)).result).toEqual({ kind: "refused", reason: "no_sender" });
  });

  it("signs out one session only", async () => {
    const address = email();
    await invite(address);
    const [first, second] = [await open(address), await open(address)];
    await signIn.closeSession(hashSessionToken(first.token), now);
    await expect(authenticate(first.token)).rejects.toThrow("Authentication failed");
    await expect(authenticate(second.token)).resolves.toBeDefined();
    expect(await audits()).toContain("team.member.signed-out");
  });

  it("hands out a sign-in attempt once, also under concurrent callbacks, and drops expired ones", async () => {
    const attempt = { stateHash: randomUUID(), nonce: "n", codeVerifier: "v", expiresAt };
    await signIn.saveAttempt(attempt, now);
    const taken = await Promise.all(Array.from({ length: 5 }, () => signIn.takeAttempt(attempt.stateHash, now)));
    expect(taken.filter(Boolean)).toEqual([{ nonce: "n", codeVerifier: "v" }]);

    const late = { ...attempt, stateHash: randomUUID() };
    await signIn.saveAttempt(late, now);
    await expect(signIn.takeAttempt(late.stateHash, expiresAt)).resolves.toBeNull();
    const stale = { ...attempt, stateHash: randomUUID(), expiresAt: new Date(now.getTime() - 1) };
    await signIn.saveAttempt(stale, now);
    await signIn.saveAttempt({ ...attempt, stateHash: randomUUID() }, now);
    expect(await database.signInAttempt.findUnique({ where: { stateHash: stale.stateHash } })).toBeNull();
  });
});
