-- CreateEnum
CREATE TYPE "ProcessingState" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "VideoSource" ADD COLUMN     "attemptKey" UUID,
ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "leaseUntil" TIMESTAMP(3),
ADD COLUMN     "state" "ProcessingState" NOT NULL DEFAULT 'QUEUED';

-- CreateIndex
CREATE INDEX "VideoSource_state_leaseUntil_idx" ON "VideoSource"("state", "leaseUntil");

