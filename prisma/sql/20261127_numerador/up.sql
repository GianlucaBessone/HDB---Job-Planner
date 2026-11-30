-- CreateTable
CREATE TABLE "Numerador" (
    "serie" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "ultimo" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Numerador_pkey" PRIMARY KEY ("serie","anio")
);

