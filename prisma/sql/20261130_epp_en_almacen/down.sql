-- DropForeignKey
ALTER TABLE "EppItem" DROP CONSTRAINT "EppItem_productoId_fkey";

-- DropIndex
DROP INDEX "EppItem_productoId_key";

-- AlterTable
ALTER TABLE "EppItem" DROP COLUMN "productoId";

