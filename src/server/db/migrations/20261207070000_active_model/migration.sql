-- AlterTable
ALTER TABLE `Project` ADD COLUMN `activeModelSeenAt` DATETIME(3) NULL,
    ADD COLUMN `activeModelVersion` VARCHAR(50) NULL;

