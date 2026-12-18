// Permite correr pruebas unitarias en TypeScript con `node --test` sin dependencias:
// resuelve el alias `@/` y las importaciones relativas sin extensión, como lo hace Next.
import { register } from 'node:module';

register('./resolver.mjs', import.meta.url);
