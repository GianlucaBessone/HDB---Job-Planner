-- CreateTable
CREATE TABLE "InformeOperativo" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "periodoDesde" TEXT NOT NULL,
    "periodoHasta" TEXT NOT NULL,
    "etiqueta" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'borrador',
    "esquemaVersion" TEXT NOT NULL DEFAULT '1.0',
    "datos" JSONB NOT NULL,
    "resumen" JSONB,
    "datosCalculadosAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observaciones" TEXT,
    "resumenEjecutivo" TEXT,
    "conclusiones" TEXT,
    "puntosAtencion" TEXT,
    "analisisIa" JSONB,
    "conclusionesConIa" BOOLEAN NOT NULL DEFAULT false,
    "creadoPorId" TEXT,
    "creadoPorNombre" TEXT,
    "generadoPorId" TEXT,
    "generadoPorNombre" TEXT,
    "generadoAt" TIMESTAMP(3),
    "validadoPorId" TEXT,
    "validadoPorNombre" TEXT,
    "validadoAt" TIMESTAMP(3),
    "hashIntegridad" TEXT,
    "actualizadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InformeOperativo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InformeOperativo_tipo_periodoDesde_key" ON "InformeOperativo"("tipo", "periodoDesde");

-- CreateIndex
CREATE INDEX "InformeOperativo_tipo_periodoHasta_idx" ON "InformeOperativo"("tipo", "periodoHasta");

-- CreateIndex
CREATE INDEX "InformeOperativo_estado_idx" ON "InformeOperativo"("estado");

-- Un informe validado no se modifica ni se borra (trazabilidad). Mismo criterio que la copia congelada de presupuestos.
CREATE OR REPLACE FUNCTION informe_operativo_validado_inmutable() RETURNS trigger AS $$
BEGIN
    IF OLD."estado" = 'validado' THEN
        RAISE EXCEPTION 'El informe operativo % está validado y no se puede modificar ni borrar', OLD."id";
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "InformeOperativo_validado_inmutable"
    BEFORE UPDATE OR DELETE ON "InformeOperativo"
    FOR EACH ROW EXECUTE FUNCTION informe_operativo_validado_inmutable();
