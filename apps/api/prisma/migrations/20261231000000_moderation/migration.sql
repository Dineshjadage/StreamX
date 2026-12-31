-- CreateEnum
CREATE TYPE "AdminAction" AS ENUM ('APPROVE', 'WITHHOLD', 'DISMISS_REPORT', 'GRANT_UPLOADS', 'REVOKE_UPLOADS');

-- AlterTable
ALTER TABLE "Video" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "VideoReport" (
    "id" UUID NOT NULL,
    "videoId" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "VideoReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" "AdminAction" NOT NULL,
    "targetId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VideoReport_closedAt_createdAt_idx" ON "VideoReport"("closedAt", "createdAt");

-- CreateIndex
CREATE INDEX "VideoReport_videoId_reporterId_closedAt_idx" ON "VideoReport"("videoId", "reporterId", "closedAt");

-- CreateIndex
CREATE INDEX "AdminEvent_createdAt_idx" ON "AdminEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "VideoReport" ADD CONSTRAINT "VideoReport_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoReport" ADD CONSTRAINT "VideoReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

