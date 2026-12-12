-- CreateTable
CREATE TABLE "PartnerSettings" (
    "partnerProfileId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "slug" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "accent" TEXT,
    "personLabel" TEXT,
    "partnerType" TEXT,
    "support" TEXT,
    "languages" TEXT[],
    "defaultLanguage" TEXT NOT NULL,
    "states" TEXT[],
    "model" TEXT NOT NULL,
    "poolBps" INTEGER,
    "discountIds" UUID[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerSettings_pkey" PRIMARY KEY ("partnerProfileId")
);

-- CreateTable
CREATE TABLE "PartnerProduct" (
    "partnerProfileId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "priceCents" INTEGER,
    "baseCents" INTEGER,
    "partnerRetailCents" INTEGER CHECK ("partnerRetailCents" >= "priceCents"),
    "floorExtraCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerProduct_pkey" PRIMARY KEY ("partnerProfileId","productId")
);

-- CreateTable
CREATE TABLE "PartnerOrderTerms" (
    "orderId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "partnerProfileId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerOrderTerms_pkey" PRIMARY KEY ("orderId")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSettings_slug_key" ON "PartnerSettings"("slug");

-- CreateIndex
CREATE INDEX "PartnerSettings_companyId_status_idx" ON "PartnerSettings"("companyId", "status");

-- CreateIndex
CREATE INDEX "PartnerProduct_productId_idx" ON "PartnerProduct"("productId");

-- CreateIndex
CREATE INDEX "PartnerOrderTerms_companyId_partnerProfileId_createdAt_idx" ON "PartnerOrderTerms"("companyId", "partnerProfileId", "createdAt");

-- AddForeignKey
ALTER TABLE "PartnerSettings" ADD CONSTRAINT "PartnerSettings_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerProduct" ADD CONSTRAINT "PartnerProduct_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerSettings"("partnerProfileId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerProduct" ADD CONSTRAINT "PartnerProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerOrderTerms" ADD CONSTRAINT "PartnerOrderTerms_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Server-only, with tenant and product scope checked by the portal.
ALTER TABLE "PartnerSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerProduct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerOrderTerms" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "PartnerSettings", "PartnerProduct", "PartnerOrderTerms" FROM anon, authenticated;
ALTER TABLE "PartnerSettings"
  ALTER COLUMN "languages" SET NOT NULL, ALTER COLUMN "states" SET NOT NULL, ALTER COLUMN "discountIds" SET NOT NULL,
  ADD CHECK ("status" IN ('DRAFT','ACTIVE','SUSPENDED')),
  ADD CHECK ("model" IN ('COMMISSION','WHITE_LABEL')),
  ADD CHECK ("poolBps" BETWEEN 0 AND 10000),
  ADD CHECK ("status" <> 'ACTIVE' OR (cardinality("states") > 0 AND ("model" <> 'COMMISSION' OR "poolBps" IS NOT NULL)));
ALTER TABLE "PartnerProduct"
  ADD CHECK ("floorExtraCents" >= 0 AND "baseCents" > 0 AND "priceCents" > 0),
  ADD CHECK (NOT active OR "priceCents" IS NOT NULL);
