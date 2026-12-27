import { useEffect, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Play, Settings, ScrollText } from 'lucide-react';
import { type AppSettings, fetchLivePreviewBlob, fetchProfiles, fetchSettings, type Profile, startBatchJob, type StudentRow, uploadExcel } from './api/client';
import { DataGrid } from './components/DataGrid';
import { PreviewModal } from './components/PreviewModal';
import { SettingsModal } from './components/SettingsModal';
import './App.css';

interface JobProgress {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  percentage: number;
  stage: string;
  message: string;
}

export default function App() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [imgVersion, setImgVersion] = useState(0);
  const [job, setJob] = useState<JobProgress | null>(null);

  const loadConfig = async () => {
    const [pData, sData] = await Promise.all([fetchProfiles(), fetchSettings()]);
    setProfiles(pData.profiles);
    setSettings(sData);
    if (!selectedProfileId && pData.profiles.length > 0) {
      setSelectedProfileId(pData.profiles[0].id);
    }
    setImgVersion((v) => v + 1);
  };

  useEffect(() => {
    loadConfig().catch((err) => setErrorMsg(err.message));
  }, []);

  const selectedProfile = profiles.find((p) => p.id === selectedProfileId);
  const activePreset = settings?.presets.find((p) => p.id === settings.active_preset_id);

  const handleExcelUpload = async (file: File | undefined) => {
    if (!file || !selectedProfileId) return;
    setErrorMsg('');
    setJob(null);
    try {
      const data = await uploadExcel(selectedProfileId, file);
      setColumns(data.columns);
      setRows(data.rows);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleLivePreview = async () => {
    const firstChecked = rows.find((r) => r._selected);
    if (!firstChecked || !selectedProfileId) return;
    setErrorMsg('');
    try {
      const url = await fetchLivePreviewBlob(selectedProfileId, firstChecked);
      setPreviewUrl(url);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const handleGenerateBatch = async () => {
    if (!selectedProfileId) return;
    setErrorMsg('');
    try {
      const jobId = await startBatchJob(selectedProfileId, rows);
      setJob({
        jobId,
        status: 'running',
        percentage: 1,
        stage: 'Queued',
        message: 'Starting batch job...',
      });

      const es = new EventSource(`/api/jobs/${jobId}/events`);
      es.addEventListener('progress', (event) => {
        const data = JSON.parse((event as MessageEvent).data);
        setJob({
          jobId,
          status: data.status,
          percentage: data.percentage,
          stage: data.stage,
          message: data.message,
        });
        if (data.status === 'completed' || data.status === 'failed') {
          es.close();
        }
      });
      es.onerror = () => {
        es.close();
      };
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start batch');
    }
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <h1>Certificate Management Tool</h1>
          {activePreset && (
            <span className="badge">
              {activePreset.name} ({activePreset.width}×{activePreset.height} {activePreset.unit}) |
              Offset: X {activePreset.offset_x_mm}mm, Y {activePreset.offset_y_mm}mm
            </span>
          )}
        </div>
        <div className="btn-group">
          <button type="button" className="btn-secondary" onClick={() => setShowSettings(true)}>
            <Settings size={16} /> Settings
          </button>
          <a href="/api/logs/download" className="btn-secondary link-btn">
            <ScrollText size={16} /> Logs
          </a>
        </div>
      </header>

      {errorMsg && <div className="error-banner">{errorMsg}</div>}

      {/* Step 1: Profile Selector + Sample Preview */}
      <section className="card profile-split">
        <div>
          <h2>1. Select Certificate Profile</h2>
          <div className="profile-list">
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                className={p.id === selectedProfileId ? 'profile-item active' : 'profile-item'}
                onClick={() => {
                  setSelectedProfileId(p.id);
                  setRows([]);
                  setJob(null);
                }}
              >
                <strong>{p.name}</strong>
                <small>Courses: {p.target_courses.join(', ')}</small>
              </button>
            ))}
          </div>
        </div>

        {selectedProfile && (
          <div className="sample-box">
            <h3>Sample Template Preview</h3>
            <img
              src={`/api/profiles/${selectedProfile.id}/template-image?v=${imgVersion}`}
              alt="No stationery image uploaded yet"
              className="sample-img"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <p className="muted">
              Orientation: <strong>{selectedProfile.overrides?.orientation || selectedProfile.default_orientation}</strong>
              <br />
              Required Columns: {selectedProfile.required_columns.join(', ')}
            </p>
          </div>
        )}
      </section>

      {/* Step 2: Upload Excel */}
      <section className="card upload-bar">
        <div>
          <h2>2. Upload Master Excel (.xlsx)</h2>
          <p className="muted">Only records matching the selected profile will be loaded.</p>
        </div>
        <label className="btn-primary file-btn">
          <FileSpreadsheet size={18} /> Choose Excel File
          <input
            type="file"
            accept=".xlsx,.xls"
            hidden
            onChange={(e) => handleExcelUpload(e.target.files?.[0])}
          />
        </label>
      </section>

      {/* Step 3: Editable Grid + Actions */}
      {rows.length > 0 && (
        <>
          <DataGrid columns={columns} rows={rows} onChangeRows={setRows} />

          <section className="card action-bar">
            <button
              type="button"
              className="btn-secondary"
              disabled={!rows.some((r) => r._selected)}
              onClick={handleLivePreview}
            >
              <Eye size={16} /> 1-Record Live Preview
            </button>

            <button
              type="button"
              className="btn-primary"
              disabled={!rows.some((r) => r._selected) || job?.status === 'running'}
              onClick={handleGenerateBatch}
            >
              <Play size={16} /> Generate Matter-Only PDF & Final Proof (.zip)
            </button>
          </section>
        </>
      )}

      {/* Real-Time Progress Bar */}
      {job && (
        <section className="card">
          <div className="progress-header">
            <strong>{job.stage}</strong>
            <span>{job.percentage}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${job.percentage}%` }} />
          </div>
          <p className="muted">{job.message}</p>

          {job.status === 'completed' && (
            <a href={`/api/jobs/${job.jobId}/download`} className="btn-primary link-btn">
              <Download size={16} /> Download Batch (.zip)
            </a>
          )}
        </section>
      )}

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          profiles={profiles}
          selectedProfileId={selectedProfileId}
          onClose={() => setShowSettings(false)}
          onSaved={loadConfig}
        />
      )}

      {previewUrl && (
        <PreviewModal
          pdfUrl={previewUrl}
          onClose={() => {
            URL.revokeObjectURL(previewUrl);
            setPreviewUrl(null);
          }}
        />
      )}
    </div>
  );
}