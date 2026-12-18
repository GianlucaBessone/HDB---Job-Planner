import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSIONES = ['.ts', '.tsx', '/index.ts'];

export async function resolve(especificador, contexto, siguiente) {
    let ruta = null;
    if (especificador.startsWith('@/')) {
        ruta = path.join(raiz, especificador.slice(2));
    } else if (especificador.startsWith('./') || especificador.startsWith('../')) {
        if (contexto.parentURL?.startsWith('file:')) {
            ruta = path.resolve(path.dirname(fileURLToPath(contexto.parentURL)), especificador);
        }
    }
    if (ruta && !path.extname(ruta)) {
        for (const ext of EXTENSIONES) {
            if (existsSync(ruta + ext)) return siguiente(pathToFileURL(ruta + ext).href, contexto);
        }
    }
    if (ruta && especificador.startsWith('@/')) return siguiente(pathToFileURL(ruta).href, contexto);
    return siguiente(especificador, contexto);
}
