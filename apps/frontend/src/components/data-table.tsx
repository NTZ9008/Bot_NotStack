import { tr } from '../lib/i18n';
import { flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox } from '@/components/icons';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { Pagination, usePagedItems, type MorePages } from '@/components/pagination';

export interface TableView {
    sorting: SortingState;
    page: number;
    pageSize?: number;
}

/**
 * ตารางกลางของทั้งระบบ (TanStack Table + shadcn Table)
 * - คลิกหัวคอลัมน์ที่ enableSorting เพื่อเรียง
 * - globalFilter = ข้อความค้นหาที่กรองทุกคอลัมน์
 * - label = ชื่อตาราง (caption) — ทำให้กล่องเลื่อนแนวนอนกด Tab เข้าไปเลื่อนด้วยคีย์บอร์ดได้
 * - แบ่งหน้าเสมอ (pageSize แถว/หน้า, แถบเปลี่ยนหน้าซ่อนเองถ้ามีหน้าเดียว); more = useInfiniteQuery ที่โหลดหน้าต่อจาก API
 * - view + onViewChange = ให้หน้าแม่จำการเรียงและเลขหน้าไว้ตอนตารางถูกถอดออก (view อ่านครั้งแรกครั้งเดียว, onViewChange ต้องคงที่)
 */
export function DataTable<TData>({
    columns,
    data,
    empty = tr('common.noData'),
    globalFilter,
    rowClassName,
    onRowClick,
    className,
    label,
    pageSize,
    more,
    paginate = true,
    view,
    onViewChange,
}: {
    columns: ColumnDef<TData, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    data: TData[];
    empty?: ReactNode;
    globalFilter?: string;
    rowClassName?: (row: TData) => string | undefined;
    onRowClick?: (row: TData) => void;
    className?: string;
    label?: string;
    pageSize?: number;
    more?: MorePages;
    // false = ข้อมูลแบ่งหน้ามาจาก API แล้ว (หน้าแม่วาง Pagination เอง)
    paginate?: boolean;
    view?: TableView;
    onViewChange?: (view: TableView) => void;
}) {
    const captionId = useId();
    const [sorting, setSorting] = useState<SortingState>(view?.sorting ?? []);
    const table = useReactTable({
        data,
        columns,
        state: { sorting, globalFilter },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        enableSortingRemoval: true,
    });
    const allRows = table.getRowModel().rows;
    const { pageItems, pagination } = usePagedItems(allRows, {
        pageSize: view?.pageSize ?? pageSize,
        initialPage: view?.page,
        more,
        resetKey: globalFilter,
    });
    const { page, pageSize: size } = pagination;
    useEffect(() => onViewChange?.({ sorting, page, pageSize: size }), [onViewChange, sorting, page, size]);
    const rows = paginate ? pageItems : allRows;

    return (
        <div className="space-y-3">
            <div className={cn('overflow-hidden rounded-xl border border-border bg-card', className)}>
                <Table
                    containerProps={
                        label
                            ? {
                                  tabIndex: 0,
                                  role: 'region',
                                  'aria-labelledby': captionId,
                                  className: 'outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset',
                              }
                            : undefined
                    }
                >
                    {label && (
                        <caption id={captionId} className="sr-only">
                            {label}
                        </caption>
                    )}
                    <TableHeader className="bg-muted/50">
                        {table.getHeaderGroups().map((headerGroup) => (
                            <TableRow key={headerGroup.id} className="hover:bg-transparent">
                                {headerGroup.headers.map((header) => {
                                    const sorted = header.column.getIsSorted();
                                    return (
                                        <TableHead
                                            key={header.id}
                                            scope="col"
                                            // only the sorted column carries aria-sort; never "none"
                                            aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                                            className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                                        >
                                            {header.isPlaceholder ? null : header.column.getCanSort() ? (
                                                <button
                                                    type="button"
                                                    className="inline-flex items-center gap-1 rounded-md px-1 -mx-1 py-0.5 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                                    onClick={header.column.getToggleSortingHandler()}
                                                >
                                                    {flexRender(header.column.columnDef.header, header.getContext())}
                                                    {sorted === 'asc' ? (
                                                        <ArrowUp className="size-3.5 text-primary" />
                                                    ) : sorted === 'desc' ? (
                                                        <ArrowDown className="size-3.5 text-primary" />
                                                    ) : (
                                                        <ArrowUpDown className="size-3 opacity-45" />
                                                    )}
                                                </button>
                                            ) : (
                                                flexRender(header.column.columnDef.header, header.getContext())
                                            )}
                                        </TableHead>
                                    );
                                })}
                            </TableRow>
                        ))}
                    </TableHeader>
                    <TableBody>
                        {rows.length ? (
                            rows.map((row) => (
                                <TableRow
                                    key={row.id}
                                    tabIndex={onRowClick ? 0 : undefined}
                                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                                    onKeyDown={
                                        onRowClick
                                            ? (e) => {
                                                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                                      e.preventDefault();
                                                      onRowClick(row.original);
                                                  }
                                              }
                                            : undefined
                                    }
                                    className={cn(
                                        rowClassName?.(row.original),
                                        onRowClick && 'cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none',
                                    )}
                                >
                                    {row.getVisibleCells().map((cell) => (
                                        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                                    ))}
                                </TableRow>
                            ))
                        ) : (
                            <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={columns.length} className="h-32 text-center text-muted-foreground">
                                    {typeof empty === 'string' ? (
                                        <div className="flex flex-col items-center justify-center gap-2 py-4">
                                            <span className="grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
                                                <Inbox className="size-5" aria-hidden />
                                            </span>
                                            <p className="text-sm text-muted-foreground">{empty}</p>
                                        </div>
                                    ) : (
                                        empty
                                    )}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>
            {paginate && <Pagination {...pagination} />}
        </div>
    );
}
