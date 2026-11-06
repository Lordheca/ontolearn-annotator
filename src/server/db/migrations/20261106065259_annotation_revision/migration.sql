-- AlterTable
ALTER TABLE `Annotation` ADD COLUMN `crystalKey` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `AnnotationRevision` (
    `id` VARCHAR(191) NOT NULL,
    `dataFileId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL,
    `workflowId` VARCHAR(191) NULL,
    `workflowVersion` VARCHAR(191) NULL,
    `trace` JSON NULL,
    `annotations` JSON NOT NULL,
    `userId` VARCHAR(191) NULL,
    `savedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AnnotationRevision_dataFileId_revision_key`(`dataFileId`, `revision`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Annotation_dataFileId_crystalKey_idx` ON `Annotation`(`dataFileId`, `crystalKey`);

-- AddForeignKey
ALTER TABLE `AnnotationRevision` ADD CONSTRAINT `AnnotationRevision_dataFileId_fkey` FOREIGN KEY (`dataFileId`) REFERENCES `DataFile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
