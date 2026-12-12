CREATE TABLE "PortalStoreLink" (
  "code" TEXT PRIMARY KEY CHECK ("code" ~ '^gv_[a-f0-9]{32}$'),
  "userId" UUID NOT NULL UNIQUE,
  "companyId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "PortalStoreLink" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "PortalStoreLink" FROM anon, authenticated;
CREATE UNIQUE INDEX "Order_store_request" ON "Order" ("companyId", ("referralMetadata"#>>'{store,requestId}'))
  WHERE "referralSource"='portal_store';
