CREATE TYPE "TemplateParameterFormat" AS ENUM ('POSITIONAL', 'NAMED');
-- Existing rows keep the positional behaviour they were sent with.
ALTER TABLE "MessageTemplate" ADD COLUMN "parameterFormat" "TemplateParameterFormat" NOT NULL DEFAULT 'POSITIONAL';
