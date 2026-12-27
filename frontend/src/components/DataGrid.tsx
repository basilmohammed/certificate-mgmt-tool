import React from 'react';
import type { DataRow, InputMode } from '../types';

interface DataGridProps {
  columns: string[];
  rows: DataRow[];
  inputMode: InputMode;
  onUpdateCell: (rowId: number, col: string, value: string) => void;
  onToggleRow: (rowId: number) => void;
  onToggleAll: (checked: boolean) => void;
  onInsertRowAfter: (afterRowId: number) => void;
  onRemoveRow: (rowId: number) => void;
}

export const DataGrid: React.FC<DataGridProps> = ({
  columns,
  rows,
  inputMode,
  onUpdateCell,
  onToggleRow,
  onToggleAll,
  onInsertRowAfter,
  onRemoveRow,
}) => {
  const allSelected = rows.length > 0 && rows.every((r) => r._selected);

  if (rows.length === 0) {
    return (
      <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center text-sm text-slate-500">
        {inputMode === 'excel'
          ? 'Upload an Excel (.xlsx) file to load matching student records.'
          : 'No rows yet. Switch to Manual Entry to start typing records.'}
      </div>
    );
  }

  return (
    <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-xs">
        <thead className="bg-slate-50">
          <tr>
            <th className="px-3 py-2.5 text-left">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={(e) => onToggleAll(e.target.checked)}
                title="Select / Deselect All"
              />
            </th>
            <th className="px-2 py-2.5 text-left font-semibold text-slate-600">#</th>
            {columns.map((col) => (
              <th key={col} className="px-3 py-2.5 text-left font-semibold text-slate-600 whitespace-nowrap">
                {col}
              </th>
            ))}
            {inputMode === 'manual' && (
              <th className="px-3 py-2.5 text-center font-semibold text-slate-600">Row Actions</th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, idx) => (
            <tr key={row._row_id} className={row._selected ? 'bg-white' : 'bg-slate-50 opacity-60'}>
              <td className="px-3 py-2">
                <input
                  type="checkbox"
                  checked={Boolean(row._selected)}
                  onChange={() => onToggleRow(row._row_id)}
                />
              </td>
              <td className="px-2 py-2 text-slate-400">{idx + 1}</td>
              {columns.map((col) => (
                <td key={col} className="px-2 py-1.5 min-w-[140px]">
                  <input
                    type="text"
                    value={String(row[col] ?? '')}
                    onChange={(e) => onUpdateCell(row._row_id, col, e.target.value)}
                    placeholder={col}
                    className="w-full px-2 py-1 border border-slate-200 rounded focus:outline-none focus:border-blue-500 text-xs"
                  />
                </td>
              ))}
              {inputMode === 'manual' && (
                <td className="px-2 py-1.5 whitespace-nowrap text-center space-x-1">
                  <button
                    type="button"
                    onClick={() => onInsertRowAfter(row._row_id)}
                    title="Add new row below"
                    className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold"
                  >
                    + Row
                  </button>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveRow(row._row_id)}
                      title="Remove row"
                      className="px-2 py-1 rounded bg-rose-50 text-rose-600 hover:bg-rose-100"
                    >
                      ✕
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};