import { useMemo, useState } from "react";
import { Checkbox } from "./inputs";
import { Button, Menu, type MenuItem } from "./actions";
import { Icon } from "./icons";
import { EmptyState, Skeleton } from "./feedback";
import { useLabels, useDesign } from "./provider";
import { formatNumber } from "./format";
import { cx } from "./cx";

export interface Column<T> {
  id: string;
  header: string;
  /** Cell content. */ cell: (row: T) => any;
  /** Plain value used for sorting; omit to make the column unsortable. */ sortValue?: (
    row: T,
  ) => string | number | null;
  align?: "start" | "end";
  width?: string;
  /** On phones the card shows the first two key columns plus every column marked `showOnPhone`. */ showOnPhone?: boolean;
  /** Hide the data-label on phones (for the title column). */ primary?: boolean;
}
export interface DataTableProps<T> {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowId: (row: T) => string;
  loading?: boolean;
  empty?: { title: string; description?: string; action?: any };
  selectable?: boolean;
  selected?: string[];
  onSelectedChange?: (ids: string[]) => void;
  bulkActions?: any;
  rowActions?: (row: T) => MenuItem[];
  rowActionsLabel?: (row: T) => string;
  onRowOpen?: (row: T) => void;
  pageSize?: number;
  sort?: { id: string; dir: "asc" | "desc" };
  onSortChange?: (s: { id: string; dir: "asc" | "desc" }) => void;
  totalCount?: number;
  className?: string;
}

/** Sticky header, sortable columns, row selection with a bulk bar, row menus, page controls; each row becomes a card on phones. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowId,
  loading,
  empty,
  selectable,
  selected = [],
  onSelectedChange,
  bulkActions,
  rowActions,
  rowActionsLabel,
  onRowOpen,
  pageSize = 25,
  sort,
  onSortChange,
  totalCount,
  className,
}: DataTableProps<T>) {
  const labels = useLabels();
  const { locale } = useDesign();
  const [innerSort, setInnerSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(0);
  const cur = sort ?? innerSort;
  const sorted = useMemo(() => {
    if (!cur) return rows;
    const col = columns.find((c) => c.id === cur.id);
    if (!col?.sortValue) return rows;
    const sv = col.sortValue;
    const f = cur.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = sv(a),
        y = sv(b);
      if (x == null) return 1;
      if (y == null) return -1;
      return (
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), locale, { numeric: true })) * f
      );
    });
  }, [rows, cur?.id, cur?.dir]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const pg = Math.min(page, pages - 1);
  const visible = sorted.slice(pg * pageSize, pg * pageSize + pageSize);
  const ids = visible.map(rowId);
  const allOn = ids.length > 0 && ids.every((i) => selected.includes(i));
  const someOn = ids.some((i) => selected.includes(i));
  const toggleSort = (c: Column<T>) => {
    if (!c.sortValue) return;
    const next =
      cur?.id === c.id && cur.dir === "asc"
        ? { id: c.id, dir: "desc" as const }
        : { id: c.id, dir: "asc" as const };
    onSortChange ? onSortChange(next) : setInnerSort(next);
    setPage(0);
  };
  const toggleRow = (id: string) =>
    onSelectedChange?.(
      selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id],
    );
  const total = totalCount ?? rows.length;

  if (loading) return <Skeleton variant="table" rows={6} />;
  if (!rows.length)
    return (
      <div className="poe-table-wrap">
        <EmptyState
          compact
          title={empty?.title ?? labels.noResults}
          description={empty?.description}
          action={empty?.action}
        />
      </div>
    );
  return (
    <div className={cx("poe-datatable", className)}>
      {selectable && selected.length ? (
        <div className="poe-table__bulk" role="region" aria-live="polite">
          <span className="poe-tnum">
            <strong>{formatNumber(selected.length, locale)}</strong> {labels.rowsSelected}
          </span>
          <span className="poe-table__bulk-actions">
            {bulkActions}
            <Button variant="tertiary" size="S" onClick={() => onSelectedChange?.([])}>
              {labels.clearSelection}
            </Button>
          </span>
        </div>
      ) : null}
      <div className="poe-table-wrap">
        <table className="poe-table">
          <caption className="poe-sr-only">{caption}</caption>
          <thead>
            <tr>
              {selectable ? (
                <th scope="col" className="poe-table__sel">
                  <Checkbox
                    label={<span className="poe-sr-only">{labels.selectAllRows}</span>}
                    checked={allOn}
                    indeterminate={!allOn && someOn}
                    onChange={(c) =>
                      onSelectedChange?.(
                        c
                          ? Array.from(new Set([...selected, ...ids]))
                          : selected.filter((s) => !ids.includes(s)),
                      )
                    }
                  />
                </th>
              ) : null}
              {columns.map((c) => {
                const on = cur?.id === c.id;
                const ariaSort = on
                  ? cur!.dir === "asc"
                    ? "ascending"
                    : "descending"
                  : c.sortValue
                    ? "none"
                    : undefined;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={ariaSort as any}
                    className={cx(c.align === "end" && "is-end", c.primary && "is-primary")}
                    style={c.width ? { width: c.width } : undefined}
                  >
                    {c.sortValue ? (
                      <button
                        type="button"
                        className="poe-table__sort"
                        onClick={() => toggleSort(c)}
                      >
                        {c.header}
                        <Icon
                          name={on ? (cur!.dir === "asc" ? "chevron-up" : "chevron-down") : "sort"}
                          size={14}
                        />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
              {rowActions ? (
                <th scope="col" className="poe-table__act">
                  <span className="poe-sr-only">{labels.moreActions}</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const id = rowId(row);
              const on = selected.includes(id);
              return (
                <tr
                  key={id}
                  className={cx(on && "is-selected", onRowOpen && "is-clickable")}
                  onClick={
                    onRowOpen
                      ? (e: any) => {
                          if (!(e.target as HTMLElement).closest("button,a,input,label"))
                            onRowOpen(row);
                        }
                      : undefined
                  }
                >
                  {selectable ? (
                    <td className="poe-table__sel">
                      <Checkbox
                        label={<span className="poe-sr-only">{labels.selectRow}</span>}
                        checked={on}
                        onChange={() => toggleRow(id)}
                      />
                    </td>
                  ) : null}
                  {columns.map((c) => (
                    <td
                      key={c.id}
                      data-label={c.primary ? undefined : c.header}
                      className={cx(
                        c.align === "end" && "is-end",
                        c.primary && "is-primary",
                        c.showOnPhone === false && "is-phone-hidden",
                      )}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                  {rowActions ? (
                    <td className="poe-table__act">
                      <Menu
                        items={rowActions(row)}
                        label={rowActionsLabel?.(row) ?? labels.moreActions}
                        triggerSize="S"
                      />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="poe-table__foot">
        <span className="poe-tnum poe-muted">
          {formatNumber(total, locale)} {labels.rows}
        </span>
        {pages > 1 ? (
          <nav className="poe-pager" aria-label={labels.page}>
            <Button
              variant="secondary"
              size="S"
              leadingIcon="chevron-left"
              disabled={pg === 0}
              onClick={() => setPage(pg - 1)}
            >
              {labels.previous}
            </Button>
            <span className="poe-tnum">
              {labels.page} {pg + 1} {labels.of} {pages}
            </span>
            <Button
              variant="secondary"
              size="S"
              trailingIcon="chevron-right"
              disabled={pg >= pages - 1}
              onClick={() => setPage(pg + 1)}
            >
              {labels.nextPage}
            </Button>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
