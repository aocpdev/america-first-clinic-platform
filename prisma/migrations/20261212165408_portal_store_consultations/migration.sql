-- Customer meeting links must never travel through the shared referral metadata.
CREATE TABLE "StoreConsultation" (
  "orderId" UUID PRIMARY KEY REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('demo','test')),
  "examId" INTEGER NOT NULL CHECK ("examId" = 5359),
  "state" TEXT NOT NULL DEFAULT 'WAITING',
  "callbackDigest" TEXT UNIQUE,
  "patientExamId" TEXT UNIQUE,
  "meetingUrl" TEXT,
  "rxConfirmed" BOOLEAN NOT NULL DEFAULT false,
  "tracking" TEXT,
  "carrier" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
ALTER TABLE "StoreConsultation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "StoreConsultation" FROM PUBLIC, anon, authenticated;
