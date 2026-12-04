-- DropForeignKey
ALTER TABLE "VacacionPeriodo" DROP CONSTRAINT "VacacionPeriodo_operatorId_fkey";

-- AlterTable
ALTER TABLE "SystemSetting" DROP COLUMN "diasAvisoVacaciones";

-- DropTable
DROP TABLE "VacacionPeriodo";

