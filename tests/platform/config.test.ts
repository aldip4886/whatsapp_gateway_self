import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../src/platform/config.js";

const validEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://localhost/whatsapp_gateway",
  REDIS_URL: "redis://localhost:6379",
  WHATSAPP_API_VERSION: "v23.0",
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: "local-test-token",
  WHATSAPP_APP_SECRET: "local-app-secret",
};

describe("loadConfig", () => {
  it("loads the required runtime configuration", () => {
    expect(loadConfig(validEnv)).toEqual({
      nodeEnv: "test",
      campaignApprovalThreshold: 1_000,
      messageRetentionDays: 365,
      databaseUrl: validEnv.DATABASE_URL,
      redisUrl: validEnv.REDIS_URL,
      whatsappApiVersion: validEnv.WHATSAPP_API_VERSION,
      whatsappWebhookVerifyToken: validEnv.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
      whatsappAppSecret: validEnv.WHATSAPP_APP_SECRET,
    });
  });

  it("loads the optional WhatsApp Business Account ID for template synchronization", () => {
    expect(loadConfig({ ...validEnv, WHATSAPP_BUSINESS_ACCOUNT_ID: " 1234567890 " }).whatsappBusinessAccountId).toBe("1234567890");
  });

  it("reads the message retention period and refuses one that redelivered webhooks could outlive", () => {
    expect(loadConfig({ ...validEnv, MESSAGE_RETENTION_DAYS: "90" }).messageRetentionDays).toBe(90);
    expect(loadConfig({ ...validEnv, MESSAGE_RETENTION_DAYS: "" }).messageRetentionDays).toBe(365);
    for (const value of ["0", "7", "-1", "90.5", "setahun", "99999"]) {
      expect(() => loadConfig({ ...validEnv, MESSAGE_RETENTION_DAYS: value })).toThrowError(ConfigError);
    }
  });

  it("defaults NODE_ENV to development", () => {
    const { NODE_ENV: _, ...withoutNodeEnv } = validEnv;

    expect(loadConfig(withoutNodeEnv).nodeEnv).toBe("development");
  });

  it("rejects missing required configuration", () => {
    const { REDIS_URL: _, ...missingRedisUrl } = validEnv;

    expect(() => loadConfig(missingRedisUrl)).toThrowError(
      new ConfigError("Missing required environment variable: REDIS_URL"),
    );
  });

  it("rejects an unsupported environment", () => {
    expect(() => loadConfig({ ...validEnv, NODE_ENV: "staging" })).toThrowError(
      new ConfigError("NODE_ENV must be development, test, or production"),
    );
  });
});
