-- AlterTable
ALTER TABLE `Source` ADD COLUMN `uploadBatchId` VARCHAR(30) NULL;

-- CreateIndex
CREATE INDEX `Source_uploadBatchId_idx` ON `Source`(`uploadBatchId`);

