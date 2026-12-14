-- Keep the existing RX catalog at rollout. New products require explicit publication.
SET LOCAL lock_timeout = '4s';
ALTER TABLE "Product" ADD COLUMN "rxVisible" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Product" p SET "rxVisible" = true
FROM "ProductCategory" c
WHERE p."active" AND p."categoryId" = c.id AND c."companyId" = p."companyId"
  AND c.name <> 'Clinical Services';
