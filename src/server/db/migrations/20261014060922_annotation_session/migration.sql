-- CreateTable
CREATE TABLE `AnnotationSession` (
    `id` VARCHAR(191) NOT NULL,
    `dataFileId` VARCHAR(191) NOT NULL,
    `workflowId` VARCHAR(191) NOT NULL,
    `workflowVersion` VARCHAR(191) NOT NULL,
    `trace` JSON NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AnnotationSession_dataFileId_key`(`dataFileId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AnnotationSession` ADD CONSTRAINT `AnnotationSession_dataFileId_fkey` FOREIGN KEY (`dataFileId`) REFERENCES `DataFile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
