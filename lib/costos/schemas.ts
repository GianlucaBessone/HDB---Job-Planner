import { z } from 'zod';
import { esFecha } from '@/lib/presupuestosServicio/calculos';
import { RUBROS_FACTURA } from '@/lib/costos/facturas';
import { CLASES_RECURSO, PROPIEDADES, RUBROS_COSTO, UNIDADES_COSTO, UNIDADES_RECURSO } from '@/lib/costos/calculo';

const id = z.string().trim().min(1).max(64);
const textoOpcional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const fecha = z.string().refine((f) => esFecha(f) && f >= '2000-01-01' && f <= '2100-12-31', 'Fecha inválida');
const costo = z.number().positive('El costo tiene que ser mayor a 0').max(10_000_000_000, 'El costo es demasiado alto');

const recursoBase = z.object({
    nombre: z.string().trim().min(2, 'Escribí el nombre').max(120),
    clase: z.enum(CLASES_RECURSO),
    propiedad: z.enum(PROPIEDADES),
    identificacion: textoOpcional(40),
    unidad: z.enum(UNIDADES_RECURSO),
    proveedorId: id.nullish().transform((v) => v || null),
    observaciones: textoOpcional(500),
});
export const recursoCrearSchema = recursoBase.extend({ costo: costo.nullable(), vigenteDesde: fecha });
/** La clase no cambia: las cargas hechas quedarían en otro rubro. */
export const recursoEditarSchema = z.union([z.object({ activo: z.boolean() }).strict(), recursoBase.omit({ clase: true }).strict()]);
export const vigenciaRecursoSchema = z.object({ costo, vigenteDesde: fecha });

export const costoProyectoSchema = z.object({
    rubro: z.enum(RUBROS_COSTO),
    recursoId: id.nullish().transform((v) => v || null),
    descripcion: z.string().trim().min(2, 'Escribí una descripción').max(200),
    fecha,
    fechaHasta: fecha.nullish().transform((v) => v || null),
    enCurso: z.boolean().default(false),
    cantidad: z.number().min(0, 'La cantidad no puede ser negativa').max(1_000_000, 'La cantidad es demasiado alta'),
    unidad: z.enum(UNIDADES_COSTO),
    costoUnitario: costo,
    comprobante: textoOpcional(60),
    observaciones: textoOpcional(500),
});

export const costoMaterialSchema = z.object({
    clave: z.string().trim().min(1).max(300),
    costoUnitario: z.number().min(0, 'El costo no puede ser negativo').max(10_000_000_000).nullable(),
});

const importeFactura = z.number().positive('El importe tiene que ser mayor a 0').max(10_000_000_000, 'El importe es demasiado alto');
const proyectoFactura = z.string({ message: 'Elegí el proyecto' }).trim().min(1, 'Elegí el proyecto').max(64);
/** Reparto completo de una factura: reemplaza al anterior. Vacío: queda sin asignar. */
export const asignacionFacturaSchema = z.object({
    lineas: z.array(z.discriminatedUnion('modo', [
        z.object({ modo: z.literal('suma'), projectId: proyectoFactura, rubro: z.enum(RUBROS_FACTURA, { message: 'Elegí el rubro' }), importe: importeFactura }).strict(),
        z.object({
            modo: z.literal('respalda'), projectId: proyectoFactura, importe: importeFactura,
            respalda: z.discriminatedUnion('tipo', [
                z.object({ tipo: z.literal('carga'), id }).strict(),
                z.object({ tipo: z.literal('viaje'), id }).strict(),
                z.object({ tipo: z.literal('materiales') }).strict(),
            ]),
        }).strict(),
        z.object({ modo: z.literal('general'), importe: importeFactura }).strict(),
    ])).max(30, 'Hasta 30 partes por factura'),
});
