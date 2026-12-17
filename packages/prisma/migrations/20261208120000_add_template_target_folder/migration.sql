-- AlterTable
ALTER TABLE "DocumentMeta" ADD COLUMN     "targetFolderId" TEXT;

-- CreateIndex
CREATE INDEX "DocumentMeta_targetFolderId_idx" ON "DocumentMeta"("targetFolderId");

-- AddForeignKey
ALTER TABLE "DocumentMeta" ADD CONSTRAINT "DocumentMeta_targetFolderId_fkey" FOREIGN KEY ("targetFolderId") REFERENCES "Folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
