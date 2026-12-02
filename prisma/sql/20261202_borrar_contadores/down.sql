-- CreateTable
CREATE TABLE "CotizacionCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CotizacionCounter_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "CuentaCorrienteCounter" (
    "serie" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CuentaCorrienteCounter_pkey" PRIMARY KEY ("serie","year")
);

-- CreateTable
CREATE TABLE "InventarioCounter" (
    "serie" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InventarioCounter_pkey" PRIMARY KEY ("serie","year")
);

-- CreateTable
CREATE TABLE "OtCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OtCounter_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "PresupuestoServicioCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PresupuestoServicioCounter_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "RemitoEntregaCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RemitoEntregaCounter_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "TicketCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TicketCounter_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "VentaCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "VentaCounter_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "ViajeCounter" (
    "year" INTEGER NOT NULL,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ViajeCounter_pkey" PRIMARY KEY ("year")
);


-- Se recuperan los valores desde el numerador común.
INSERT INTO "OtCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'OT';
INSERT INTO "VentaCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'VTA';
INSERT INTO "RemitoEntregaCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'REM';
INSERT INTO "CotizacionCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'COT';
INSERT INTO "TicketCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'TCK';
INSERT INTO "ViajeCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'VJE';
INSERT INTO "PresupuestoServicioCounter" ("year", "currentNumber") SELECT "anio", "ultimo" FROM "Numerador" WHERE "serie" = 'PS';
INSERT INTO "CuentaCorrienteCounter" ("serie", "year", "currentNumber") SELECT CASE "serie" WHEN 'NCC' THEN 'NC' ELSE "serie" END, "anio", "ultimo" FROM "Numerador" WHERE "serie" IN ('REC', 'ND', 'NCC');
INSERT INTO "InventarioCounter" ("serie", "year", "currentNumber") SELECT CASE "serie" WHEN 'RCP' THEN 'REC' ELSE "serie" END, "anio", "ultimo" FROM "Numerador" WHERE "serie" IN ('MOV', 'OPI', 'CNT', 'OC', 'RCP');
