ALTER TABLE "Reservation" ADD COLUMN "journey" TEXT;
CREATE INDEX "Reservation_campaignId_journey_idx" ON "Reservation"("campaignId", "journey");
CREATE TABLE "Visit" (
  visitor TEXT NOT NULL,
  "session" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "device" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "steps" TEXT[] DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "Visit_pkey" PRIMARY KEY ("session","campaignId")
);
CREATE INDEX "Visit_createdAt_idx" ON "Visit"("createdAt");
