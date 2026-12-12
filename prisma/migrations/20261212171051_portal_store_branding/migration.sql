CREATE TABLE "StoreBrand" (
  "partnerProfileId" UUID PRIMARY KEY REFERENCES "PartnerSettings"("partnerProfileId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "logo" TEXT,
  "primaryColor" TEXT,
  "surfaceColor" TEXT,
  "hostname" TEXT,
  "challenge" TEXT,
  "attached" BOOLEAN NOT NULL DEFAULT false,
  "verifiedHost" TEXT UNIQUE,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK ("verifiedHost" IS NULL OR ("hostname" IS NOT NULL AND "verifiedHost" = "hostname" AND "attached")),
  CHECK ("hostname" IS NULL OR ("challenge" IS NOT NULL AND "hostname"=lower("hostname"))),
  CHECK ("primaryColor" IS NULL OR "primaryColor" ~ '^#[0-9a-fA-F]{6}$'),
  CHECK ("surfaceColor" IS NULL OR "surfaceColor" ~ '^#[0-9a-fA-F]{6}$')
);
ALTER TABLE "StoreBrand" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "StoreBrand" FROM PUBLIC, anon, authenticated;
CREATE UNIQUE INDEX "StoreBrand_attached_host" ON "StoreBrand" ("hostname") WHERE "attached";
