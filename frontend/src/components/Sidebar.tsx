import React from 'react';
import type { DocType } from '../types';

interface SidebarProps {
    activeDocType: DocType;
    collapsed: boolean;
    onToggleCollapse: () => void;
    onSelectDocType: (docType: DocType) => void;
}

const NAV_ITEMS: { id: DocType; label: string; short: string; icon: string }[] = [
    { id: 'certificate', label: 'Certificates', short: 'Cert', icon: '🎓' },
    { id: 'hall_ticket', label: 'Hall Tickets', short: 'Hall', icon: '🪪' },
    { id: 'mark_list', label: 'Mark Lists', short: 'Mark', icon: '📊' },
];

export const Sidebar: React.FC<SidebarProps> = ({
    activeDocType,
    collapsed,
    onToggleCollapse,
    onSelectDocType,
}) => {
    return (
        <aside
            className={`flex flex-col bg-slate-900 text-slate-100 transition-all duration-200 shrink-0 ${collapsed ? 'w-16' : 'w-56'
                }`}
        >
            <div className="flex items-center justify-between px-3 py-4 border-b border-slate-800">
                {!collapsed && <span className="font-semibold text-sm tracking-wide">Modules</span>}
                <button
                    type="button"
                    onClick={onToggleCollapse}
                    title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-300 ml-auto"
                >
                    {collapsed ? '»' : '«'}
                </button>
            </div>

            <nav className="flex-1 py-3 space-y-1 px-2">
                {NAV_ITEMS.map((item) => {
                    const isActive = activeDocType === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelectDocType(item.id)}
                            title={item.label}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${isActive
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                }`}
                        >
                            <span className="text-base">{item.icon}</span>
                            {!collapsed && <span>{item.label}</span>}
                        </button>
                    );
                })}
            </nav>
        </aside>
    );
};