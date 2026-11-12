-- CreateTable
CREATE TABLE `QualityVote` (
    `id` VARCHAR(191) NOT NULL,
    `dataFileId` VARCHAR(191) NOT NULL,
    `crystalKey` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `value` VARCHAR(191) NOT NULL,
    `active` BOOLEAN NULL DEFAULT true,
    `resetAt` DATETIME(3) NULL,
    `resetInRevision` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `QualityVote_dataFileId_crystalKey_userId_active_key`(`dataFileId`, `crystalKey`, `userId`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `QualityVote` ADD CONSTRAINT `QualityVote_dataFileId_fkey` FOREIGN KEY (`dataFileId`) REFERENCES `DataFile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
