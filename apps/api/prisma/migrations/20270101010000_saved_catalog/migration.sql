-- CreateTable
CREATE TABLE "SavedVideo" (
    "userId" UUID NOT NULL,
    "videoId" UUID NOT NULL,

    CONSTRAINT "SavedVideo_pkey" PRIMARY KEY ("userId","videoId")
);

-- CreateIndex
CREATE INDEX "SavedVideo_videoId_idx" ON "SavedVideo"("videoId");

-- CreateIndex
CREATE INDEX "Video_approved_premium_createdAt_id_idx" ON "Video"("approved", "premium", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Video_creatorId_createdAt_id_idx" ON "Video"("creatorId", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "SavedVideo" ADD CONSTRAINT "SavedVideo_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedVideo" ADD CONSTRAINT "SavedVideo_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

