export type AppConfig = {
  nodeEnv: "development" | "test" | "production";
  databaseUrl: string;
  redisUrl: string;
  whatsappApiVersion: string;
  whatsappWebhookVerifyToken: string;
  whatsappAppSecret: string;
  whatsappAccessToken?: string;
  whatsappSenderId?: string;
  whatsappPhoneNumberId?: string;
  whatsappBusinessAccountId?: string;
  campaignApprovalThreshold: number;
  /** Message content older than this is deleted. */
  messageRetentionDays: number;
};

const DEFAULT_MESSAGE_RETENTION_DAYS = 365;
/** Meta redelivers webhooks for up to 7 days; a deleted message must not come back. */
const MIN_MESSAGE_RETENTION_DAYS = 8;
const MAX_MESSAGE_RETENTION_DAYS = 3_650;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new ConfigError(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  if (nodeEnv !== "development" && nodeEnv !== "test" && nodeEnv !== "production") {
    throw new ConfigError("NODE_ENV must be development, test, or production");
  }
  const campaignApprovalThreshold = env.CAMPAIGN_APPROVAL_THRESHOLD === undefined ? 1_000 : Number(env.CAMPAIGN_APPROVAL_THRESHOLD);
  if (!Number.isSafeInteger(campaignApprovalThreshold) || campaignApprovalThreshold < 1) {
    throw new ConfigError("CAMPAIGN_APPROVAL_THRESHOLD must be a positive integer");
  }
  const retention = env.MESSAGE_RETENTION_DAYS?.trim();
  const messageRetentionDays = retention ? Number(retention) : DEFAULT_MESSAGE_RETENTION_DAYS;
  if (!Number.isSafeInteger(messageRetentionDays) || messageRetentionDays < MIN_MESSAGE_RETENTION_DAYS || messageRetentionDays > MAX_MESSAGE_RETENTION_DAYS) {
    throw new ConfigError(`MESSAGE_RETENTION_DAYS must be a whole number from ${MIN_MESSAGE_RETENTION_DAYS} to ${MAX_MESSAGE_RETENTION_DAYS}`);
  }

  return {
    nodeEnv,
    campaignApprovalThreshold,
    messageRetentionDays,
    databaseUrl: required(env, "DATABASE_URL"),
    redisUrl: required(env, "REDIS_URL"),
    whatsappApiVersion: required(env, "WHATSAPP_API_VERSION"),
    whatsappWebhookVerifyToken: required(env, "WHATSAPP_WEBHOOK_VERIFY_TOKEN"),
    whatsappAppSecret: required(env, "WHATSAPP_APP_SECRET"),
    ...(env.WHATSAPP_ACCESS_TOKEN?.trim() ? { whatsappAccessToken: env.WHATSAPP_ACCESS_TOKEN.trim() } : {}),
    ...(env.WHATSAPP_SENDER_ID?.trim() ? { whatsappSenderId: env.WHATSAPP_SENDER_ID.trim() } : {}),
    ...(env.WHATSAPP_PHONE_NUMBER_ID?.trim() ? { whatsappPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID.trim() } : {}),
    ...(env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() ? { whatsappBusinessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID.trim() } : {}),
  };
}
