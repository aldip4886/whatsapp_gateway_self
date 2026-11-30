export type AppConfig = {
  nodeEnv: "development" | "test" | "production";
  databaseUrl: string;
  redisUrl: string;
  whatsappApiVersion: string;
  whatsappWebhookVerifyToken: string;
  whatsappAppSecret: string;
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

  return {
    nodeEnv,
    databaseUrl: required(env, "DATABASE_URL"),
    redisUrl: required(env, "REDIS_URL"),
    whatsappApiVersion: required(env, "WHATSAPP_API_VERSION"),
    whatsappWebhookVerifyToken: required(env, "WHATSAPP_WEBHOOK_VERIFY_TOKEN"),
    whatsappAppSecret: required(env, "WHATSAPP_APP_SECRET"),
  };
}
