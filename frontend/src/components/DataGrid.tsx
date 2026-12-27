import { useState } from 'react';
import { type StudentRow } from '../api/client';

interface DataGridProps {
  columns: string[];
  rows: StudentRow[];
  onChangeRows: (updated: StudentRow[]) => void;
}

const PAGE_SIZE = 25;

export function DataGrid({ columns, rows, onChangeRows }: DataGridProps) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const startIdx = (safePage - 1) * PAGE_SIZE;
  const visibleRows = rows.slice(startIdx, startIdx + PAGE_SIZE);
  const selectedCount = rows.filter((r) => r._selected).length;

  const toggleAll = (checked: boolean) => {
    onChangeRows(rows.map((r) => ({ ...r, _selected: checked })));
  };

  const toggleRow = (rowId: number) => {
    onChangeRows(rows.map((r) => (r._row_id === rowId ? { ...r, _selected: !r._selected } : r)));
  };

  const updateCell = (rowId: number, col: string, value: string) => {
    onChangeRows(rows.map((r) => (r._row_id === rowId ? { ...r, [col]: value } : r)));
  };

  return (
    <div className="card">
      <div className="grid-toolbar">
        <div>
          <strong>Matched Records:</strong> {rows.length} &nbsp;|&nbsp;{' '}
          <strong>Selected for Print:</strong> {selectedCount}
        </div>
        <div className="btn-group">
          <button type="button" className="btn-secondary" onClick={() => toggleAll(true)}>
            Select All
          </button>
          <button type="button" className="btn-secondary" onClick={() => toggleAll(false)}>
            Deselect All
          </button>
        </div>
      </div>

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th style={{ width: 44 }}>Print</th>
              <th style={{ width: 50 }}>#</th>
              {columns.map((col) => (
                <th key={col}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row._row_id} className={row._selected ? '' : 'row-dimmed'}>
                <td>
                  <input
                    type="checkbox"
                    checked={row._selected}
                    onChange={() => toggleRow(row._row_id)}
                  />
                </td>
                <td>{row._row_id}</td>
                {columns.map((col) => (
                  <td key={col}>
                    <input
                      type="text"
                      className="cell-input"
                      value={String(row[col] ?? '')}
                      onChange={(e) => updateCell(row._row_id, col, e.target.value)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button
            type="button"
            className="btn-secondary"
            disabled={safePage === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </button>
          <span>
            Page {safePage} of {totalPages}
          </span>
          <button
            type="button"
            className="btn-secondary"
            disabled={safePage === totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}