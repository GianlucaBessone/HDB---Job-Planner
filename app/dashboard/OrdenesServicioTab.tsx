'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { IndicadorCabecera, Skeleton, Tooltip } from '@/components/ui';
import type { ResumenOrdenes } from '@/lib/dashboard/agregacion';
import { etiquetaMes } from '@/lib/dashboard/periodo';
import { PALETA_SERIES } from '@/lib/graficos/tema';
import { opcionApiladas, opcionBarrasHorizontales, opcionTendencia } from './graficos';

const PanelGrafico = dynamic(() => import('@/components/ui/PanelGrafico').then(m => m.PanelGrafico), {
    ssr: false,
    loading: () => <Skeleton className="h-[220px] w-full rounded-2xl" />,
});

const num = (v: number, d = 0) => v.toLocaleString('es-AR', { maximumFractionDigits: d });
const pesos = (v: number) => `$ ${num(Math.round(v))}`;
/** Los dos tramos de `processTimes`, en ese orden. */
const TRAMO = ['Firma a cobro', 'Cobro a pago'];

/** Órdenes de servicio del Tablero general: cantidad, facturación, horas de mano de obra y tiempos de cobro. */
export default function OrdenesServicioTab({ data }: { data: ResumenOrdenes }) {
    const { kpis, trends } = data;
    const [firmaOc, ocPago] = trends.processTimes;

    const opcionFacturacion = useMemo(() => opcionApiladas(
        trends.revenue.map(r => etiquetaMes(r.label)),
        [
            { nombre: 'Mano de obra', valores: trends.revenue.map(r => Math.round(r.mo)), color: PALETA_SERIES[0] },
            { nombre: 'Materiales', valores: trends.revenue.map(r => Math.round(r.materiales)), color: PALETA_SERIES[5] },
        ],
        { formato: pesos }
    ), [trends.revenue]);

    const opcionHoras = useMemo(() => opcionTendencia(
        trends.laborHours.map(h => ({ etiqueta: etiquetaMes(h.label), clave: h.label, valor: h.avgHours })),
        { sufijo: ' h', decimales: 1, nombre: 'Horas por orden' }
    ), [trends.laborHours]);

    const opcionTiempos = useMemo(() => opcionBarrasHorizontales(
        trends.processTimes.map((t, i) => ({ etiqueta: TRAMO[i] ?? t.name, valor: t.days, detalle: `${TRAMO[i] ?? t.name} · ${t.count} ${t.count === 1 ? 'orden' : 'órdenes'}` })),
        { sufijo: ' días', decimales: 1 }
    ), [trends.processTimes]);

    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                <IndicadorCabecera rotulo="Órdenes" valor={num(kpis.totalOrdenes)} detalle="sin anuladas" />
                <Tooltip content="Cobro total final de las órdenes con cobro generado.">
                    <IndicadorCabecera rotulo="Facturado" valor={pesos(kpis.facturadoTotal)} />
                </Tooltip>
                <Tooltip content="Cobro total final / cantidad de órdenes del período.">
                    <IndicadorCabecera rotulo="Cobro promedio" valor={pesos(kpis.globalAvgBillingTicket)} detalle="por orden" />
                </Tooltip>
                <Tooltip content="Horas de mano de obra cargadas / cantidad de órdenes del período.">
                    <IndicadorCabecera rotulo="Mano de obra promedio" valor={num(kpis.globalAvgTimeTicket, 1)} unidad="h" detalle="por orden" />
                </Tooltip>
                <Tooltip content="Órdenes con cobro generado que todavía no tienen fecha de pago.">
                    <IndicadorCabecera rotulo="Cobros sin pagar" valor={num(kpis.ocSinPago)} estado={kpis.ocSinPago > 0 ? 'En Riesgo' : null} detalle={kpis.ocSinPago === 1 ? 'orden' : 'órdenes'} />
                </Tooltip>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <PanelGrafico
                    className="lg:col-span-7"
                    titulo="Facturación por mes"
                    subtitulo="Últimos 6 meses con cobros · por fecha de alta de la orden"
                    ayuda="Cobro generado de cada mes, separado en mano de obra y materiales."
                    alto="M"
                    opcion={opcionFacturacion}
                    vacio={trends.revenue.length === 0}
                    mensajeVacio="Ninguna orden del período tiene cobro generado."
                />
                <PanelGrafico
                    className="lg:col-span-5"
                    titulo="Mano de obra por orden"
                    subtitulo="Promedio mensual de horas"
                    alto="M"
                    opcion={opcionHoras}
                    vacio={trends.laborHours.length === 0}
                    mensajeVacio="Sin horas de mano de obra cargadas."
                />
            </div>

            <PanelGrafico
                titulo="Tiempos de cobro"
                subtitulo={`Promedio en días · ${firmaOc.count} ${firmaOc.count === 1 ? 'orden firmada' : 'órdenes firmadas'} con cobro, ${ocPago.count} ${ocPago.count === 1 ? 'pagada' : 'pagadas'}`}
                ayuda="De la firma del cliente a la generación del cobro, y de la generación al pago. Solo cuentan las órdenes que ya tienen las dos fechas."
                alto="S"
                opcion={opcionTiempos}
                vacio={firmaOc.count === 0 && ocPago.count === 0}
                mensajeVacio="Todavía no hay órdenes con firma y cobro."
            />
        </div>
    );
}
