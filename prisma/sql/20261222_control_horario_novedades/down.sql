-- DropForeignKey
ALTER TABLE "ControlHorarioNovedad" DROP CONSTRAINT "ControlHorarioNovedad_operatorId_fkey";

-- DropTable
DROP TABLE "ControlHorarioNovedad";

-- AlterTable
ALTER TABLE "ControlHorarioAjuste" DROP COLUMN "horasExtra";
