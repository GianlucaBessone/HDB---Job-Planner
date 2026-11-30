-- AlterTable
ALTER TABLE "EppItem" ADD COLUMN     "productoId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "EppItem_productoId_key" ON "EppItem"("productoId");

-- AddForeignKey
ALTER TABLE "EppItem" ADD CONSTRAINT "EppItem_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "Producto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

