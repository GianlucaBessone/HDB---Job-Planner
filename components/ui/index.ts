// Componentes base del sistema de diseño (docs/DESIGN_SYSTEM.md).
export { Button } from './Button';
export type { ButtonProps, ButtonVariant, ButtonSize } from './Button';
export { Field, Input, Select, Textarea } from './Input';
export { default as PersonaSelect } from './PersonaSelect';
export { default as ListaBuscable } from './ListaBuscable';
export type { PersonaOpcion } from './PersonaSelect';
export { MoneyInput } from './MoneyInput';
export type { MoneyInputProps } from './MoneyInput';
export { Badge } from './Badge';
export type { BadgeTone } from './Badge';
export { Panel, Stat } from './Panel';
export { EmptyState, ErrorState, LoadingState, Spinner, Skeleton } from './States';
export { Dialog, ConfirmDialogBase } from './Dialog';
export { Drawer } from './Drawer';
export { Tabs, SegmentedControl } from './Tabs';
export type { TabItem } from './Tabs';
export { Pagination } from './Pagination';
export { Tooltip } from './Tooltip';
export { BarraSeleccion, useSeleccion } from './BarraSeleccion';
export { useConfirmar } from './useConfirmar';
export { default as PageHeader } from '../ModuleHeader';
export { DataTable } from './DataTable';
export type { ColumnaTabla, AgrupacionTabla, DataTableProps, ValorCelda } from './DataTable';
export { FilterBar, FilterSelect, useFiltros } from './FilterBar';
export type { DefinicionFiltro, OpcionFiltro, ValoresFiltro } from './FilterBar';
export { EstadoCumplimiento, Sparkline, BarraAvance, IndicadorCabecera } from './Indicadores';
export { Actualizado } from './Actualizado';
export type { Cumplimiento, SentidoVariacion, TonoEstado } from './Indicadores';
// PanelGrafico se importa directo ('@/components/ui/PanelGrafico'): arrastra ECharts y no debe
// entrar en cada pantalla que use el índice.
export { ConfirmarEliminacion } from './ConfirmarEliminacion';
export { MenuAcciones } from './MenuAcciones';
export { Switch } from './Switch';
export type { AccionMenu } from './MenuAcciones';
