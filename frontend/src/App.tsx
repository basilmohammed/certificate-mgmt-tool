import React, { useEffect, useMemo, useState } from 'react';
import { fetchLivePreviewBlob, fetchProfiles, fetchSettings, saveSettings, startBatchJob, uploadExcel, uploadProfileTemplate } from './api/client';
import { DataGrid } from './components/DataGrid';
import { PreloaderOverlay } from './components/PreloaderOverlay';
import { Sidebar } from './components/Sidebar';
import type { DataRow, DocType, InputMode, PagePreset, Profile } from './types';

function createEmptyRow(profile: Profile, rowId: number): DataRow {
  const row: DataRow = { _row_id: rowId, _selected: true };
  profile.required_columns.forEach((col) => {
    row[col] = col === 'NAME OF PROJECT' ? profile.project_code : '';
  });
  return row;
}

export default function App() {
  // Navigation & Profiles
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeDocType, setActiveDocType] = useState<DocType>('certificate');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');

  // Settings & Presets
  const [presets, setPresets] = useState<PagePreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'page' | 'template'>('page');

  // Dual Input & Grid State
  const [inputMode, setInputMode] = useState<InputMode>('excel');
  const [rows, setRows] = useState<DataRow[]>([]);
  const [nextRowId, setNextRowId] = useState(1);

  // UI Feedback, Preview & Batch Job State
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [jobState, setJobState] = useState<{
    jobId: string;
    percentage: number;
    stage: string;
    message: string;
    status: string;
  } | null>(null);

  const loadInitialData = async () => {
    setLoadingMsg('Loading workspace...');
    try {
      const [profRes, setRes] = await Promise.all([fetchProfiles(), fetchSettings()]);
      const loadedProfiles: Profile[] = profRes.profiles || [];
      setProfiles(loadedProfiles);
      setPresets(setRes.presets || []);
      setActivePresetId(setRes.active_preset_id || setRes.presets?.[0]?.id || '');

      const firstInModule = loadedProfiles.find((p) => p.doc_type === activeDocType);
      if (firstInModule) setSelectedProfileId(firstInModule.id);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to initialize application.');
    } finally {
      setLoadingMsg(null);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  const moduleProfiles = useMemo(
    () => profiles.filter((p) => p.doc_type === activeDocType),
    [profiles, activeDocType]
  );

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) || moduleProfiles[0] || null,
    [profiles, selectedProfileId, moduleProfiles]
  );

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) || presets[0] || null,
    [presets, activePresetId]
  );

  const handleSelectDocType = (docType: DocType) => {
    setActiveDocType(docType);
    const first = profiles.find((p) => p.doc_type === docType);
    if (first) setSelectedProfileId(first.id);
    setRows([]);
    setErrorMsg(null);
    setJobState(null);
  };

  const handleSelectProfile = (profileId: string) => {
    setSelectedProfileId(profileId);
    setErrorMsg(null);
    setJobState(null);
    const target = profiles.find((p) => p.id === profileId);
    if (inputMode === 'manual' && target) {
      setRows([createEmptyRow(target, 1)]);
      setNextRowId(2);
    } else {
      setRows([]);
    }
  };

  const handleSwitchInputMode = (mode: InputMode) => {
    setInputMode(mode);
    setErrorMsg(null);
    setJobState(null);
    if (mode === 'manual' && activeProfile) {
      setRows([createEmptyRow(activeProfile, 1)]);
      setNextRowId(2);
    } else {
      setRows([]);
    }
  };

  // Excel Upload
  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeProfile) return;
    e.target.value = '';
    setErrorMsg(null);
    setJobState(null);
    setLoadingMsg('Parsing and filtering Excel records...');
    try {
      const res = await uploadExcel(activeProfile.id, file);
      const loadedRows: DataRow[] = res.rows || [];
      setRows(loadedRows);
      setNextRowId(loadedRows.length + 1);
      if (loadedRows.length === 0) {
        setErrorMsg(`No rows matched project code "${activeProfile.project_code}".`);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingMsg(null);
    }
  };

  // Grid Handlers
  const handleUpdateCell = (rowId: number, col: string, value: string) => {
    setRows((prev) => prev.map((r) => (r._row_id === rowId ? { ...r, [col]: value } : r)));
  };

  const handleToggleRow = (rowId: number) => {
    setRows((prev) =>
      prev.map((r) => (r._row_id === rowId ? { ...r, _selected: !r._selected } : r))
    );
  };

  const handleToggleAll = (checked: boolean) => {
    setRows((prev) => prev.map((r) => ({ ...r, _selected: checked })));
  };

  const handleInsertRowAfter = (afterRowId: number) => {
    if (!activeProfile) return;
    const newRow = createEmptyRow(activeProfile, nextRowId);
    setNextRowId((id) => id + 1);
    setRows((prev) => {
      const idx = prev.findIndex((r) => r._row_id === afterRowId);
      if (idx === -1) return [...prev, newRow];
      const copy = [...prev];
      copy.splice(idx + 1, 0, newRow);
      return copy;
    });
  };

  const handleRemoveRow = (rowId: number) => {
    setRows((prev) => prev.filter((r) => r._row_id !== rowId));
  };

  // 1-Record Live Preview (groups all subject rows for Mark List)
  const handleLivePreview = async () => {
    if (!activeProfile) return;
    const checked = rows.filter((r) => r._selected);
    if (checked.length === 0) {
      setErrorMsg('Please select at least one row to preview.');
      return;
    }

    let previewRows: DataRow[] = [checked[0]];
    if (activeProfile.grouped_by) {
      const groupVal = String(checked[0][activeProfile.grouped_by] ?? '').trim();
      if (groupVal) {
        previewRows = checked.filter(
          (r) => String(r[activeProfile.grouped_by!] ?? '').trim() === groupVal
        );
      }
    }

    setErrorMsg(null);
    setLoadingMsg('Generating 1-Record Live Preview...');
    try {
      const blob = await fetchLivePreviewBlob(activeProfile.id, previewRows);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingMsg(null);
    }
  };

  // Batch Generation + SSE Progress
  const handleGenerateBatch = async () => {
    if (!activeProfile) return;
    const checked = rows.filter((r) => r._selected);
    if (checked.length === 0) {
      setErrorMsg('Please select at least one row to generate.');
      return;
    }

    setErrorMsg(null);
    setLoadingMsg('Starting batch job...');
    try {
      const { job_id } = await startBatchJob(activeProfile.id, rows);
      setLoadingMsg(null);
      setJobState({
        jobId: job_id,
        percentage: 0,
        stage: 'queued',
        message: 'Queued...',
        status: 'running',
      });

      const evtSource = new EventSource(`/api/jobs/${job_id}/events`);
      evtSource.onmessage = (event) => {
        const payload = JSON.parse(event.data);
        setJobState({
          jobId: job_id,
          percentage: payload.percentage ?? 0,
          stage: payload.stage ?? '',
          message: payload.message ?? '',
          status: payload.status ?? 'running',
        });
        if (payload.status === 'completed' || payload.status === 'failed') {
          evtSource.close();
          if (payload.status === 'failed') {
            setErrorMsg(payload.error || 'Batch generation failed.');
          }
        }
      };
      evtSource.onerror = () => {
        evtSource.close();
      };
    } catch (err: any) {
      setLoadingMsg(null);
      setErrorMsg(err.message);
    }
  };

  // Template Upload (used by First-Time Prompt & Settings)
  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeProfile) return;
    e.target.value = '';
    setLoadingMsg('Uploading template image...');
    setErrorMsg(null);
    try {
      await uploadProfileTemplate(activeProfile.id, file);
      const profRes = await fetchProfiles();
      setProfiles(profRes.profiles || []);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingMsg(null);
    }
  };

  const handleOrientationChange = async (orientation: 'portrait' | 'landscape') => {
    if (!activeProfile) return;
    setLoadingMsg('Updating orientation...');
    try {
      await fetch(`/api/profiles/${activeProfile.id}/orientation`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orientation }),
      });
      const profRes = await fetchProfiles();
      setProfiles(profRes.profiles || []);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingMsg(null);
    }
  };

  const handleResetProfile = async () => {
    if (!activeProfile) return;
    setLoadingMsg('Resetting profile overrides...');
    try {
      await fetch(`/api/profiles/${activeProfile.id}/reset`, { method: 'POST' });
      const profRes = await fetchProfiles();
      setProfiles(profRes.profiles || []);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingMsg(null);
    }
  };

  const handleSavePresetChanges = async (updatedPreset: PagePreset) => {
    const nextPresets = presets.map((p) => (p.id === updatedPreset.id ? updatedPreset : p));
    setPresets(nextPresets);
    await saveSettings({ active_preset_id: updatedPreset.id, presets: nextPresets });
  };

  const checkedCount = rows.filter((r) => r._selected).length;

  return (
    <div className="min-h-screen flex bg-slate-100 text-slate-800">
      <PreloaderOverlay visible={Boolean(loadingMsg)} message={loadingMsg || ''} />

      {/* Collapsible Left Navigation */}
      <Sidebar
        activeDocType={activeDocType}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onSelectDocType={handleSelectDocType}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Document & Certificate Studio</h1>
            <p className="text-xs text-slate-500">
              Pre-printed stationery matter generator • {activeProfile?.name || 'Select a board'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="/api/logs/download"
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
            >
              Download Logs
            </a>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 text-white hover:bg-slate-700"
            >
              ⚙️ Settings
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 space-y-5 overflow-y-auto">
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-lg text-sm flex justify-between items-center">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className="font-bold ml-4">
                ✕
              </button>
            </div>
          )}

          {/* Board Selector */}
          <section className="bg-white p-4 rounded-xl border border-slate-200">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              1. Select Board ({activeDocType.replace('_', ' ')})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {moduleProfiles.map((prof) => {
                const isSelected = activeProfile?.id === prof.id;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => handleSelectProfile(prof.id)}
                    className={`p-3 rounded-lg border text-left transition-all ${isSelected
                      ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-200'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                  >
                    <div className="font-semibold text-sm text-slate-900">{prof.board}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {prof.has_template ? 'Template ready' : 'No template configured'}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* First-Time Template Prompt */}
          {activeProfile && !activeProfile.has_template && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm text-amber-900">
                <strong>Template not configured for {activeProfile.name}:</strong> Please upload a
                scanned stationery image (.png / .jpg) so you can verify alignment with 1-Record
                Live Preview.
              </div>
              <label className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer shrink-0 text-center">
                Upload Template
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={handleTemplateUpload}
                />
              </label>
            </div>
          )}

          {/* Dual Data Input Controls */}
          {activeProfile && (
            <section className="bg-white p-4 rounded-xl border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => handleSwitchInputMode('excel')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold ${inputMode === 'excel'
                      ? 'bg-white shadow text-slate-900'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Excel Import
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchInputMode('manual')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold ${inputMode === 'manual'
                      ? 'bg-white shadow text-slate-900'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Manual Entry
                  </button>
                </div>

                {inputMode === 'excel' && (
                  <label className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer">
                    Upload Master Excel (.xlsx)
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={handleExcelUpload}
                    />
                  </label>
                )}
              </div>

              <DataGrid
                columns={activeProfile.required_columns}
                rows={rows}
                inputMode={inputMode}
                onUpdateCell={handleUpdateCell}
                onToggleRow={handleToggleRow}
                onToggleAll={handleToggleAll}
                onInsertRowAfter={handleInsertRowAfter}
                onRemoveRow={handleRemoveRow}
              />

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="text-xs text-slate-500">
                  Selected: <strong>{checkedCount}</strong> of {rows.length} row(s) • Active Preset:{' '}
                  <strong>{activePreset?.name}</strong>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleLivePreview}
                    disabled={checkedCount === 0}
                    className="px-4 py-2 rounded-lg border border-blue-600 text-blue-600 text-xs font-semibold hover:bg-blue-50 disabled:opacity-40"
                  >
                    1-Record Live Preview
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateBatch}
                    disabled={checkedCount === 0}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-40"
                  >
                    Generate Matter-Only PDF (.zip)
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* SSE Batch Progress Bar */}
          {jobState && (
            <section className="bg-white p-4 rounded-xl border border-slate-200 space-y-2">
              <div className="flex justify-between text-xs font-medium">
                <span>
                  {jobState.stage.toUpperCase()} — {jobState.message}
                </span>
                <span>{jobState.percentage}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${jobState.percentage}%` }}
                />
              </div>
              {jobState.status === 'completed' && (
                <div className="pt-2">
                  <a
                    href={`/api/jobs/${jobState.jobId}/download`}
                    className="inline-block px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    Download Final .zip Archive
                  </a>
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {/* 1-Record Live Preview Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-40 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl h-[85vh] flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center">
              <h3 className="text-sm font-semibold">1-Record Live Preview (Alignment Check)</h3>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="text-sm font-bold text-slate-500 hover:text-slate-800"
              >
                ✕ Close
              </button>
            </div>
            <iframe src={previewUrl} title="Live Preview" className="flex-1 w-full rounded-b-xl" />
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {settingsOpen && activeProfile && activePreset && (
        <div className="fixed inset-0 z-40 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold">Settings</h3>
              <button type="button" onClick={() => setSettingsOpen(false)} className="font-bold">
                ✕
              </button>
            </div>

            <div className="flex gap-2 border-b border-slate-200 pb-2">
              <button
                type="button"
                onClick={() => setSettingsTab('page')}
                className={`px-3 py-1.5 rounded text-xs font-semibold ${settingsTab === 'page' ? 'bg-blue-600 text-white' : 'bg-slate-100'
                  }`}
              >
                Page Setup & Offsets
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab('template')}
                className={`px-3 py-1.5 rounded text-xs font-semibold ${settingsTab === 'template' ? 'bg-blue-600 text-white' : 'bg-slate-100'
                  }`}
              >
                Template & Orientation
              </button>
            </div>

            {settingsTab === 'page' ? (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Active Preset</label>
                  <select
                    value={activePreset.id}
                    onChange={(e) => {
                      setActivePresetId(e.target.value);
                      saveSettings({ active_preset_id: e.target.value, presets });
                    }}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.width}×{p.height} {p.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Printer Offset X (mm)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={activePreset.offset_x_mm}
                      onChange={(e) =>
                        handleSavePresetChanges({
                          ...activePreset,
                          offset_x_mm: Number(e.target.value),
                        })
                      }
                      className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Printer Offset Y (mm)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={activePreset.offset_y_mm}
                      onChange={(e) =>
                        handleSavePresetChanges({
                          ...activePreset,
                          offset_y_mm: Number(e.target.value),
                        })
                      }
                      className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="text-slate-600">
                  Configuring: <strong>{activeProfile.name}</strong>
                </div>
                <div className="flex items-center gap-3">
                  <label className="px-3 py-2 rounded bg-blue-600 text-white font-semibold cursor-pointer">
                    Upload / Replace Template
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={handleTemplateUpload}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleResetProfile}
                    className="px-3 py-2 rounded border border-slate-300 hover:bg-slate-50"
                  >
                    Reset to Default
                  </button>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Orientation</label>
                  <div className="flex gap-2">
                    {(['portrait', 'landscape'] as const).map((orient) => {
                      const current =
                        activeProfile.overrides?.orientation || activeProfile.default_orientation;
                      return (
                        <button
                          key={orient}
                          type="button"
                          onClick={() => handleOrientationChange(orient)}
                          className={`px-3 py-1.5 rounded border capitalize ${current === orient
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'border-slate-300'
                            }`}
                        >
                          {orient}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}