-- CreateTable
CREATE TABLE "PreviewPlay" (
    "videoId" UUID NOT NULL,
    "playId" UUID NOT NULL,
    "watchedMs" INTEGER NOT NULL,

    CONSTRAINT "PreviewPlay_pkey" PRIMARY KEY ("videoId","playId")
);

-- AddForeignKey
ALTER TABLE "PreviewPlay" ADD CONSTRAINT "PreviewPlay_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

