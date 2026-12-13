-- A Meta template is identified by name and language. Widening the key keeps
-- every existing row valid because each row already has exactly one language.
DROP INDEX "MessageTemplate_organizationId_providerTemplateId_key";
CREATE UNIQUE INDEX "MessageTemplate_organizationId_providerTemplateId_language_key" ON "MessageTemplate"("organizationId", "providerTemplateId", "language");
