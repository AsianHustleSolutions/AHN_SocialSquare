-- ────────────────────────────────────────────────────────────────────────────
-- An agency billed through an AHN organization (AHN scope §10.4, P-033, D-132).
--
-- "ahnOrgId" names the AHN platform organization whose Social Square
-- subscription pays for this agency, and whose usage quota its X calls count
-- against. One AHN organization pays for at most one agency (unique). Null for
-- every existing agency: they keep the Social Square plan of D-116 until an
-- Owner links one.
--
-- Additive only: two nullable columns and an index. Nothing existing is altered.
-- ────────────────────────────────────────────────────────────────────────────

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "ahnOrgId" UUID,
ADD COLUMN "ahnLinkedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_ahnOrgId_key" ON "Organization"("ahnOrgId");
