'use client';

import { use } from 'react';
import EditorDataset from '../editor/EditorDataset';

export default function EditarDatasetPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    return <EditorDataset datasetId={id} />;
}
