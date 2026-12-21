'use client';

import EditorDataset from '../editor/EditorDataset';

/** Dataset nuevo. `?borrador=1` toma el borrador que deja el diccionario; `?duplicar=ID` copia otro dataset. */
export default function NuevoDatasetPage() {
    return <EditorDataset />;
}
