-- AlterTable
ALTER TABLE `DataFile` ADD COLUMN `archivedAt` DATETIME(3) NULL,
    ADD COLUMN `archivedById` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Source` ADD COLUMN `uploadedById` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `DataFile_archivedAt_idx` ON `DataFile`(`archivedAt`);

-- AddForeignKey
ALTER TABLE `Source` ADD CONSTRAINT `Source_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DataFile` ADD CONSTRAINT `DataFile_archivedById_fkey` FOREIGN KEY (`archivedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
