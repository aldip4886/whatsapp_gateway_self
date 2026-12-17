import { loadConfig } from "../platform/config.js";
import { createApplication } from "./bootstrap.js";

const config = loadConfig(process.env);
const application = createApplication({
  databaseUrl: config.databaseUrl,
  redisUrl: config.redisUrl,
  webhookVerifyToken: config.whatsappWebhookVerifyToken,
  webhookAppSecret: config.whatsappAppSecret,
  campaignApprovalThreshold: config.campaignApprovalThreshold,
  ...(config.whatsappSenderId === undefined ? {} : { activeSenderId: config.whatsappSenderId }),
  ...(config.googleSignIn ? { googleSignIn: config.googleSignIn } : {}),
  ...(config.whatsappAccessToken && config.whatsappBusinessAccountId
    ? { templateProvider: { accessToken: config.whatsappAccessToken, apiVersion: config.whatsappApiVersion, businessAccountId: config.whatsappBusinessAccountId } }
    : {}),
});
const port = Number(process.env.PORT ?? 3000);

application.server.listen(port, "0.0.0.0", () => {
  console.log(`WhatsApp Gateway API listening on port ${port}`);
});

async function shutdown(): Promise<void> {
  await application.close();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
