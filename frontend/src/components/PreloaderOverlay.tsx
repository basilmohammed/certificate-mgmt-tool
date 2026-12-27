import React from 'react';

interface PreloaderOverlayProps {
    visible: boolean;
    message?: string;
}

export const PreloaderOverlay: React.FC<PreloaderOverlayProps> = ({
    visible,
    message = 'Processing, please wait...',
}) => {
    if (!visible) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs">
            <div className="bg-white rounded-xl shadow-xl px-6 py-5 flex items-center gap-4">
                <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-medium text-slate-700">{message}</span>
            </div>
        </div>
    );
};