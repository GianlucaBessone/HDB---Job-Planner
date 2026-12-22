/**
 * Carga o actualiza en el Centro de ayuda los artículos de datos e indicadores (`scripts/ayuda/articulosBI.ts`),
 * sin tocar el resto. Cada artículo se busca por slug: si existe se reescribe (y sus preguntas frecuentes se
 * reemplazan), si no se crea. Conserva vistas y votos.
 *
 *   DATABASE_URL=<base> npx tsx scripts/ayudaBI.ts
 */
import { PrismaClient } from '@prisma/client';
import { ARTICULOS_BI } from './ayuda/articulosBI';

const prisma = new PrismaClient();

async function main() {
    const categorias = await prisma.helpCategory.findMany({ select: { id: true, slug: true } });
    const idCategoria = new Map(categorias.map(c => [c.slug, c.id]));

    for (const { faqs, categoria, ...art } of ARTICULOS_BI) {
        const categoryId = idCategoria.get(categoria);
        if (!categoryId) throw new Error(`Falta la categoría "${categoria}" del Centro de ayuda (correr seedHelpCenterAll).`);
        await prisma.$transaction(async tx => {
            const guardado = await tx.helpArticle.upsert({
                where: { slug: art.slug },
                update: { ...art, categoryId, isPublished: true },
                create: { ...art, categoryId },
                select: { id: true },
            });
            await tx.helpFaq.deleteMany({ where: { articleId: guardado.id } });
            if (faqs.length > 0) await tx.helpFaq.createMany({ data: faqs.map(f => ({ ...f, articleId: guardado.id })) });
        });
        console.log(`✔ ${art.slug}`);
    }
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
