-- ────────────────────────────────────────────────────────────────────────────
-- AHN SSO sessions (D-131).
--
-- Sign-in moves from Firebase to the AHN platform's central SSO. One row per
-- signed-in browser; the cookie holds a random token whose SHA-256 is
-- "tokenHash". Not tenant-scoped (a person, before any organization), so no RLS
-- policy: `orbit_app` reaches it through the default privileges every table in
-- "public" gets.
--
-- Additive only: a new table. Nothing existing is altered.
-- ────────────────────────────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "AhnSession" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "tokenHash" TEXT NOT NULL,
    "platformUserId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "avatarUrl" TEXT,
    "platformSessionId" UUID,
    "accessTokenCipher" TEXT NOT NULL,
    "refreshTokenCipher" TEXT,
    "accessExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AhnSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AhnSession_tokenHash_key" ON "AhnSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AhnSession_platformUserId_idx" ON "AhnSession"("platformUserId");

-- CreateIndex
CREATE INDEX "AhnSession_expiresAt_idx" ON "AhnSession"("expiresAt");

