import { useEffect, useRef } from 'react';

/** Sin tocar la app este tiempo, se dejan de repetir las consultas. */
const PAUSA_POR_INACTIVIDAD_MS = 3 * 60_000;
/** Volver a la pestaña dispara varios eventos juntos: alcanza con una consulta. */
const SEPARACION_MINIMA_MS = 1_000;

const EVENTOS_DE_USO = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/**
 * Repite una consulta mientras alguien usa la app. Se pausa con la pestaña oculta o sin actividad, y consulta
 * enseguida al volver. Una pestaña olvidada en pantalla no deja que la base se suspenda (lo hace tras 5 minutos sin
 * consultas) y gasta el cupo mensual de cómputo: usar este hook y no un `setInterval` suelto.
 *
 * No hace la primera consulta: eso queda en la pantalla.
 */
export function useConsultaPeriodica(
    consultar: () => void,
    intervaloMs: number,
    { activa = true, pausaMs = PAUSA_POR_INACTIVIDAD_MS }: { activa?: boolean; pausaMs?: number } = {}
) {
    const consultarRef = useRef(consultar);
    useEffect(() => { consultarRef.current = consultar; });

    useEffect(() => {
        if (!activa) return;
        let ultimoUso = Date.now();
        let ultimaConsulta = 0;

        const visible = () => document.visibilityState === 'visible';
        const ejecutar = () => {
            if (Date.now() - ultimaConsulta < SEPARACION_MINIMA_MS) return;
            ultimaConsulta = Date.now();
            consultarRef.current();
        };

        const intervalo = setInterval(() => {
            if (visible() && Date.now() - ultimoUso < pausaMs) ejecutar();
        }, intervaloMs);
        const alUsar = () => {
            const enPausa = Date.now() - ultimoUso >= pausaMs;
            ultimoUso = Date.now();
            if (enPausa && visible()) ejecutar();
        };
        const alVolver = () => {
            if (!visible()) return;
            ultimoUso = Date.now();
            ejecutar();
        };

        const opciones = { passive: true, capture: true };
        EVENTOS_DE_USO.forEach((e) => window.addEventListener(e, alUsar, opciones));
        window.addEventListener('focus', alVolver);
        document.addEventListener('visibilitychange', alVolver);
        return () => {
            clearInterval(intervalo);
            EVENTOS_DE_USO.forEach((e) => window.removeEventListener(e, alUsar, opciones));
            window.removeEventListener('focus', alVolver);
            document.removeEventListener('visibilitychange', alVolver);
        };
    }, [activa, intervaloMs, pausaMs]);
}
