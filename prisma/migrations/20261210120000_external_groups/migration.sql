-- Outside companies (vendors, clients) are groups of an external kind: their members are
-- contacts, kept off the org chart. A group can name the person on our side who owns it.
-- owner_id has no foreign key, like a project's or goal's owner; deleting the person clears it
-- in code (planEntityCleanup). Additive.
ALTER TABLE "group_kind" ADD COLUMN "external" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "group" ADD COLUMN "owner_id" TEXT;
CREATE INDEX "group_owner_id_idx" ON "group"("owner_id");
