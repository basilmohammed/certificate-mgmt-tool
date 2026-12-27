import { useState } from 'react';
import { X, RotateCcw, Upload } from 'lucide-react';
import {
    type AppSettings,
    type PagePreset,
    type Profile,
    resetProfileOverrides,
    saveSettings,
    updateProfileOrientation,
    uploadProfileTemplate,
} from '../api/client';

interface SettingsModalProps {
    settings: AppSettings;
    profiles: Profile[];
    selectedProfileId: string;
    onClose: () => void;
    onSaved: () => void;
}

export function SettingsModal({
    settings,
    profiles,
    selectedProfileId,
    onClose,
    onSaved,
}: SettingsModalProps) {
    const [tab, setTab] = useState<'page' | 'profile'>('page');
    const [draft, setDraft] = useState<AppSettings>(structuredClone(settings));
    const [targetProfileId, setTargetProfileId] = useState(selectedProfileId);
    const [statusMsg, setStatusMsg] = useState('');

    const activePreset = draft.presets.find((p) => p.id === draft.active_preset_id) || draft.presets[0];

    const updateActivePreset = (patch: Partial<PagePreset>) => {
        setDraft((prev) => ({
            ...prev,
            presets: prev.presets.map((p) => (p.id === activePreset.id ? { ...p, ...patch } : p)),
        }));
    };

    const handleSavePageSetup = async () => {
        await saveSettings(draft);
        setStatusMsg('Page setup saved.');
        onSaved();
    };

    const targetProfile = profiles.find((p) => p.id === targetProfileId) || profiles[0];
    const currentOrientation = targetProfile.overrides?.orientation || targetProfile.default_orientation;

    const handleOrientationChange = async (orientation: 'portrait' | 'landscape') => {
        await updateProfileOrientation(targetProfile.id, orientation);
        setStatusMsg(`Orientation updated to ${orientation}.`);
        onSaved();
    };

    const handleTemplateUpload = async (file: File | undefined) => {
        if (!file) return;
        await uploadProfileTemplate(targetProfile.id, file);
        setStatusMsg('Custom background template uploaded.');
        onSaved();
    };

    const handleResetProfile = async () => {
        await resetProfileOverrides(targetProfile.id);
        setStatusMsg('Profile reset to default template & orientation.');
        onSaved();
    };

    return (
        <div className="modal-backdrop">
            <div className="modal-box">
                <div className="modal-header">
                    <h2>Settings</h2>
                    <button type="button" className="icon-btn" onClick={onClose}>
                        <X size={20} />
                    </button>
                </div>

                <div className="tab-bar">
                    <button
                        type="button"
                        className={tab === 'page' ? 'tab active' : 'tab'}
                        onClick={() => setTab('page')}
                    >
                        Page Setup & Offsets
                    </button>
                    <button
                        type="button"
                        className={tab === 'profile' ? 'tab active' : 'tab'}
                        onClick={() => setTab('profile')}
                    >
                        Profile Template & Orientation
                    </button>
                </div>

                {tab === 'page' && activePreset && (
                    <div className="form-grid">
                        <label>
                            Active Preset
                            <select
                                value={draft.active_preset_id}
                                onChange={(e) => setDraft({ ...draft, active_preset_id: e.target.value })}
                            >
                                {draft.presets.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <div className="two-col">
                            <label>
                                Width ({activePreset.unit})
                                <input
                                    type="number"
                                    step="0.1"
                                    value={activePreset.width}
                                    onChange={(e) => updateActivePreset({ width: Number(e.target.value) })}
                                />
                            </label>
                            <label>
                                Height ({activePreset.unit})
                                <input
                                    type="number"
                                    step="0.1"
                                    value={activePreset.height}
                                    onChange={(e) => updateActivePreset({ height: Number(e.target.value) })}
                                />
                            </label>
                        </div>

                        <div className="two-col">
                            <label>
                                Unit
                                <select
                                    value={activePreset.unit}
                                    onChange={(e) =>
                                        updateActivePreset({ unit: e.target.value as 'mm' | 'in' })
                                    }
                                >
                                    <option value="mm">Millimetres (mm)</option>
                                    <option value="in">Inches (in)</option>
                                </select>
                            </label>
                            <div />
                        </div>

                        <div className="two-col">
                            <label>
                                Horizontal Offset X (mm)
                                <input
                                    type="number"
                                    step="0.5"
                                    value={activePreset.offset_x_mm}
                                    onChange={(e) => updateActivePreset({ offset_x_mm: Number(e.target.value) })}
                                />
                            </label>
                            <label>
                                Vertical Offset Y (mm)
                                <input
                                    type="number"
                                    step="0.5"
                                    value={activePreset.offset_y_mm}
                                    onChange={(e) => updateActivePreset({ offset_y_mm: Number(e.target.value) })}
                                />
                            </label>
                        </div>

                        <button type="button" className="btn-primary" onClick={handleSavePageSetup}>
                            Save Page Setup
                        </button>
                    </div>
                )}

                {tab === 'profile' && targetProfile && (
                    <div className="form-grid">
                        <label>
                            Certificate Profile
                            <select
                                value={targetProfileId}
                                onChange={(e) => setTargetProfileId(e.target.value)}
                            >
                                {profiles.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            Orientation
                            <select
                                value={currentOrientation}
                                onChange={(e) =>
                                    handleOrientationChange(e.target.value as 'portrait' | 'landscape')
                                }
                            >
                                <option value="landscape">Landscape</option>
                                <option value="portrait">Portrait</option>
                            </select>
                        </label>

                        <label className="upload-label">
                            <span>Replace Preview Background Image (PNG/JPG)</span>
                            <div className="file-btn">
                                <Upload size={16} /> Choose Image
                                <input
                                    type="file"
                                    accept="image/png,image/jpeg"
                                    hidden
                                    onChange={(e) => handleTemplateUpload(e.target.files?.[0])}
                                />
                            </div>
                        </label>

                        <button type="button" className="btn-secondary" onClick={handleResetProfile}>
                            <RotateCcw size={15} /> Reset Profile to Default
                        </button>
                    </div>
                )}

                {statusMsg && <p className="status-ok">{statusMsg}</p>}
            </div>
        </div>
    );
}