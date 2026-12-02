-- CreateTable
CREATE TABLE "RolFuncion" (
    "rol" TEXT NOT NULL,
    "funcionId" TEXT NOT NULL,
    "permitido" BOOLEAN NOT NULL,
    "actualizadoPorNombre" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RolFuncion_pkey" PRIMARY KEY ("rol","funcionId")
);

