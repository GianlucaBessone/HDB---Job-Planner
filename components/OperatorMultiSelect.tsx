import { useState, useRef, useEffect } from 'react';
import { X } from 'lucide-react';

interface OperatorMultiSelectProps {
    operators: any[];
    selectedIds: string[];
    onChange: (ids: string[]) => void;
    placeholder?: string;
}

export default function OperatorMultiSelect({ operators, selectedIds, onChange, placeholder = "Buscar participantes..." }: OperatorMultiSelectProps) {
    const [search, setSearch] = useState('');
    const [isOpen, setIsOpen] = useState(false);
    const [focusedIndex, setFocusedIndex] = useState(-1);
    const wrapperRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [wrapperRef]);

    const normalize = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // Cada palabra tiene que aparecer en el nombre o el puesto. Sin límite: la lista se desplaza.
    const palabras = normalize(search.trim()).split(/\s+/).filter(Boolean);
    const filteredOperators = operators.filter(op =>
        op.activo !== false &&
        !selectedIds.includes(op.id) &&
        palabras.every(w => normalize(`${op.nombreCompleto} ${op.posicion || ''}`).includes(w))
    );
    const listRef = useRef<HTMLUListElement>(null);

    // El primero filtrado queda resaltado: Enter lo agrega sin tocar las flechas
    useEffect(() => {
        setFocusedIndex(0);
    }, [search]);

    useEffect(() => {
        if (!isOpen || focusedIndex < 0) return;
        const el = listRef.current?.children[focusedIndex] as HTMLElement | undefined;
        el?.scrollIntoView({ block: 'nearest' });
    }, [focusedIndex, isOpen]);

    const handleSelect = (id: string) => {
        onChange([...selectedIds, id]);
        setSearch('');
        setFocusedIndex(0);
    };

    const handleRemove = (id: string) => {
        onChange(selectedIds.filter(selectedId => selectedId !== id));
    };

    const getOperatorName = (id: string) => {
        return operators.find(op => op.id === id)?.nombreCompleto || id;
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Backspace' && search === '' && selectedIds.length > 0) {
            handleRemove(selectedIds[selectedIds.length - 1]);
        } else if (e.key === 'Escape') {
            setIsOpen(false);
        } else if (e.key === 'Tab') {
            setIsOpen(false);
        } else if (filteredOperators.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
            e.preventDefault();
            if (!isOpen) {
                setIsOpen(true);
                return;
            }
            if (e.key === 'ArrowDown') {
                setFocusedIndex(prev => (prev + 1) % filteredOperators.length);
            } else if (e.key === 'ArrowUp') {
                setFocusedIndex(prev => (prev - 1 + filteredOperators.length) % filteredOperators.length);
            } else {
                handleSelect(filteredOperators[Math.min(Math.max(focusedIndex, 0), filteredOperators.length - 1)].id);
            }
        }
    };

    return (
        <div className="w-full relative" ref={wrapperRef}>
            <div className="min-h-10 p-1.5 bg-background border rounded-md flex flex-wrap gap-1.5 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
                {selectedIds.map(id => (
                    <span key={id} className="inline-flex items-center gap-1 px-2 py-1 bg-primary/10 text-primary text-xs rounded-full">
                        {getOperatorName(id)}
                        <button 
                            type="button" 
                            onClick={() => handleRemove(id)}
                            className="hover:bg-primary/20 rounded-full p-0.5"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                ))}
                <input
                    type="text"
                    className="flex-1 min-w-[120px] outline-none text-sm px-1 bg-transparent"
                    placeholder={selectedIds.length === 0 ? placeholder : ''}
                    value={search}
                    onChange={e => {
                        setSearch(e.target.value);
                        setIsOpen(true);
                    }}
                    onFocus={() => setIsOpen(true)}
                    onKeyDown={handleKeyDown}
                />
            </div>

            {isOpen && (
                <div className="absolute z-10 w-full mt-1 bg-card border rounded-md shadow-lg overflow-hidden">
                    {filteredOperators.length > 0 ? (
                        <ul ref={listRef} role="listbox" className="max-h-56 overflow-y-auto py-1">
                            {filteredOperators.map((op, index) => (
                                <li
                                    key={op.id}
                                    role="option"
                                    aria-selected={focusedIndex === index}
                                    className={`px-3 py-2 text-sm cursor-pointer ${focusedIndex === index ? 'bg-muted' : 'hover:bg-muted'}`}
                                    onMouseEnter={() => setFocusedIndex(index)}
                                    onMouseDown={e => e.preventDefault()}
                                    onClick={() => handleSelect(op.id)}
                                >
                                    {op.nombreCompleto} {op.posicion ? <span className="text-muted-foreground text-xs">({op.posicion})</span> : ''}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="p-3 text-sm text-muted-foreground text-center">
                            No se encontraron operadores.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
