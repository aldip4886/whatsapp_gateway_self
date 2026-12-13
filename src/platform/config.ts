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
};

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

  return {
    nodeEnv,
    campaignApprovalThreshold,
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
