import { Settings, PenTool } from 'lucide-react';

interface HeaderProps {
    currentView: 'editor' | 'settings';
    onViewChange: (view: 'editor' | 'settings') => void;
}

export const Header = ({ currentView, onViewChange }: HeaderProps) => {
    return (
        <header className="h-14 bg-gray-900 text-white flex items-center justify-between px-4 shrink-0">
            <div className="flex items-center gap-2 font-semibold">
                <PenTool size={20} className="text-blue-400" />
                <span>Local AI Writing Studio</span>
            </div>
            <div className="flex items-center gap-4">
                <button 
                    onClick={() => onViewChange('editor')}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition ${currentView === 'editor' ? 'bg-gray-800 text-white' : 'text-gray-300 hover:text-white'}`}
                >
                    Workspace
                </button>
                <button 
                    onClick={() => onViewChange('settings')}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition ${currentView === 'settings' ? 'bg-gray-800 text-white' : 'text-gray-300 hover:text-white'}`}
                >
                    <Settings size={16} />
                    Settings
                </button>
            </div>
        </header>
    );
};
