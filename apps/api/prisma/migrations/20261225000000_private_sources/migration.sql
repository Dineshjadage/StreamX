-- CreateTable
CREATE TABLE "VideoSource" (
    "videoId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "mediaType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,

    CONSTRAINT "VideoSource_pkey" PRIMARY KEY ("videoId")
);

-- CreateIndex
CREATE UNIQUE INDEX "VideoSource_key_key" ON "VideoSource"("key");

-- AddForeignKey
ALTER TABLE "VideoSource" ADD CONSTRAINT "VideoSource_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

