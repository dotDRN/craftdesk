import { useState, useEffect, useCallback } from 'react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { WorkspaceFile, WorkspaceFolder } from '../store/useWorkspaceStore';
import {
    Folder,
    FileText,
    ChevronRight,
    ChevronDown,
    FolderOpen,
    FilePlus,
    FolderPlus,
    RefreshCw,
    Trash2,
    Pencil,
    Pin,
} from 'lucide-react';
import { formatRegistry } from '../features/formats/FormatRegistry';
import { useContextStore, isContextSupportedFile } from '../stores/useContextStore';
import { extractTextFromWorkspaceFile } from '../features/formats/extractContextFileText';
import { useUIStore } from '../stores/useUIStore';
import { DocumentOutlinePanel } from './workspace/DocumentOutlinePanel';

export const Sidebar = () => {
    const { rootFolder, rootHandle, openWorkspace, requestPermission, refreshWorkspace, loading, error, createFile, createFolder, renameFile, renameFolder, deleteFile, deleteFolder } = useWorkspaceStore();
    const isLeftSidebarOpen = useUIStore((s) => s.isLeftSidebarOpen);

    const [contextMenu, setContextMenu] = useState<{
        type: 'file' | 'folder' | 'workspace',
        target: any,
        x: number,
        y: number
    } | null>(null);

    const [dialog, setDialog] = useState<{
        type: 'newFile' | 'newFolder' | 'renameFile' | 'renameFolder' | 'deleteFile' | 'deleteFolder',
        target: any
    } | null>(null);

    const [dialogInput, setDialogInput] = useState('');
    const [dialogError, setDialogError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>('files');

    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        document.addEventListener('click', handleClick);
        return () => document.removeEventListener('click', handleClick);
    }, []);

    const closeDialog = useCallback(() => {
        if (isSubmitting) return;
        setDialog(null);
        setDialogInput('');
        setDialogError('');
    }, [isSubmitting]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && dialog && !isSubmitting) {
                closeDialog();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [dialog, isSubmitting, closeDialog]);

    const handleContextMenu = (e: React.MouseEvent, type: 'file' | 'folder' | 'workspace', target: any) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({
            type,
            target,
            x: e.clientX,
            y: e.clientY
        });
    };

    const hasUnsavedChanges = (target: any): boolean => {
        const { openTabs } = useWorkspaceStore.getState();
        if (target.children) {
            // It's a folder. Check if any open tab is inside this folder and is dirty
            const prefix = target.path ? target.path + '/' : '';
            return openTabs.some(t => (prefix ? t.path.startsWith(prefix) : true) && t.isDirty);
        } else {
            // It's a file. Check if it is dirty in openTabs
            const tab = openTabs.find(t => t.path === target.path);
            return tab ? tab.isDirty : false;
        }
    };

    const handleDialogSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!dialog || isSubmitting) return;
        
        setDialogError('');
        const val = dialogInput.trim();
        
        setIsSubmitting(true);
        try {
            if (dialog.type === 'newFile') {
                if (!val) throw new Error("File name cannot be empty.");
                let finalVal = val;
                if (!val.includes('.')) finalVal += '.md';
                await createFile(dialog.target, finalVal);
            } else if (dialog.type === 'newFolder') {
                if (!val) throw new Error("Folder name cannot be empty.");
                await createFolder(dialog.target, val);
            } else if (dialog.type === 'renameFile') {
                if (!val) throw new Error("File name cannot be empty.");
                if (val === dialog.target.name) { 
                    closeDialog(); 
                    return; 
                }
                let finalVal = val;
                if (!val.includes('.')) {
                    const oldExt = dialog.target.name.split('.').pop();
                    if (oldExt) finalVal += '.' + oldExt;
                }
                await renameFile(dialog.target, finalVal);
            } else if (dialog.type === 'renameFolder') {
                if (!val) throw new Error("Folder name cannot be empty.");
                if (val === dialog.target.name) { 
                    closeDialog(); 
                    return; 
                }
                await renameFolder(dialog.target, val);
            } else if (dialog.type === 'deleteFile') {
                await deleteFile(dialog.target);
            } else if (dialog.type === 'deleteFolder') {
                await deleteFolder(dialog.target);
            }
            setDialog(null);
            setDialogInput('');
            setDialogError('');
        } catch (err: any) {
            setDialogError(err.message || 'An error occurred');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleTogglePin = async (file: WorkspaceFile) => {
        if (!isContextSupportedFile(file.name)) {
            useContextStore
                .getState()
                .setError(`Cannot attach unsupported file "${file.name}".`);
            return;
        }

        const contextStore = useContextStore.getState();
        if (contextStore.isAttached(file.path)) {
            contextStore.detachFile(file.path);
        } else {
            try {
                const openTabs = useWorkspaceStore.getState().openTabs;
                const content = await extractTextFromWorkspaceFile(file, openTabs);
                contextStore.attachFile(file.path, file.name, content);
            } catch (err: any) {
                console.error('Failed to attach file to context:', err);
                contextStore.setError(`Failed to read "${file.name}": ${err.message}`);
            }
        }
    };

    const sidebarContainerClass = `bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] h-full flex flex-col relative shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-in-out ${
        isLeftSidebarOpen
            ? 'w-60 border-r opacity-100'
            : 'w-0 border-r-0 opacity-0 pointer-events-none'
    }`;

    if (!rootFolder) {
        return (
            <aside data-testid="left-sidebar" aria-hidden={!isLeftSidebarOpen} className={sidebarContainerClass}>
                <div className="w-60 h-full flex flex-col p-4 items-center justify-center text-center">
                    <FolderOpen size={48} className="text-[var(--text-muted)] mb-4" />
                    <p className="text-[var(--text-secondary)] mb-4 text-sm">No workspace opened.</p>
                    <button 
                        onClick={openWorkspace}
                        disabled={loading}
                        className="px-4 py-2 bg-[var(--accent-primary)] text-white rounded text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                        {loading ? 'Opening...' : 'Open Folder'}
                    </button>
                    {error && <p className="text-[var(--status-error)] text-xs mt-4">{error}</p>}
                    {rootHandle && error?.includes('Permission') && (
                        <button onClick={requestPermission} className="px-4 py-2 mt-2 bg-[var(--status-warning)] text-white rounded-md text-sm hover:opacity-90 cursor-pointer">
                            Grant Permission
                        </button>
                    )}
                </div>
            </aside>
        );
    }

    return (
        <aside
            data-testid="left-sidebar"
            aria-hidden={!isLeftSidebarOpen}
            className={sidebarContainerClass}
        >
            <div
                className="w-60 h-full flex flex-col relative"
                onContextMenu={(e) => {
                    if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('flex-1')) {
                        handleContextMenu(e, 'workspace', rootFolder);
                    }
                }}
            >
                <div className="p-2 border-b border-[var(--border-subtle)] flex justify-between items-center bg-[var(--bg-surface)] shrink-0">
                <h2 className="font-semibold text-[var(--text-secondary)] text-xs uppercase tracking-wider truncate flex-1" title={rootFolder.name}>
                    {rootFolder.name}
                </h2>
                <div className="flex gap-1">
                    <button onClick={() => { setDialog({ type: 'newFile', target: rootFolder }); setDialogInput(''); }} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer" title="New File">
                        <FilePlus size={14} />
                    </button>
                    <button onClick={() => { setDialog({ type: 'newFolder', target: rootFolder }); setDialogInput(''); }} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer" title="New Folder">
                        <FolderPlus size={14} />
                    </button>
                    <button onClick={refreshWorkspace} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer" title="Refresh">
                        <RefreshCw size={14} />
                    </button>
                </div>
            </div>

            {/* Segmented Switcher: Files | Outline */}
            <div className="px-2 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px]">
                    <button
                        type="button"
                        data-testid="sidebar-tab-files"
                        onClick={() => setSidebarTab('files')}
                        className={`py-1 rounded text-center font-medium transition-colors cursor-pointer ${
                            sidebarTab === 'files'
                                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        Files
                    </button>
                    <button
                        type="button"
                        data-testid="sidebar-tab-outline"
                        onClick={() => setSidebarTab('outline')}
                        className={`py-1 rounded text-center font-medium transition-colors cursor-pointer ${
                            sidebarTab === 'outline'
                                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        Outline
                    </button>
                </div>
            </div>

            {sidebarTab === 'outline' ? (
                <DocumentOutlinePanel />
            ) : (
                <div className="flex-1 overflow-y-auto p-2">
                    <FolderNode 
                        folder={rootFolder} 
                        isRoot={true} 
                        onContextMenu={handleContextMenu}
                        onTogglePin={handleTogglePin}
                    />
                </div>
            )}

            {/* Context Menu Overlay */}
            {contextMenu && (
                <div 
                    className="fixed bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl rounded-md py-1 z-50 text-sm min-w-[160px] text-[var(--text-primary)]"
                    style={{ top: contextMenu.y, left: contextMenu.x }}
                >
                    {contextMenu.type === 'file' && (
                        <>
                            <button
                                className="w-full text-left px-4 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
                                onClick={() => {
                                    handleTogglePin(contextMenu.target);
                                    setContextMenu(null);
                                }}
                            >
                                <Pin
                                    size={14}
                                    className={
                                        useContextStore.getState().isAttached(contextMenu.target.path)
                                            ? 'fill-[var(--accent-primary)] text-[var(--accent-primary)]'
                                            : 'text-[var(--text-muted)]'
                                    }
                                />
                                {useContextStore.getState().isAttached(contextMenu.target.path)
                                    ? 'Unpin from AI Context'
                                    : 'Pin to AI Context'}
                            </button>
                            <div className="h-px bg-[var(--border-subtle)] my-1"></div>
                        </>
                    )}

                    {(contextMenu.type === 'folder' || contextMenu.type === 'workspace') && (
                        <>
                            <button className="w-full text-left px-4 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer" onClick={() => { setDialog({ type: 'newFile', target: contextMenu.target }); setDialogInput(''); }}>
                                <FilePlus size={14} /> New File
                            </button>
                            <button className="w-full text-left px-4 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer" onClick={() => { setDialog({ type: 'newFolder', target: contextMenu.target }); setDialogInput(''); }}>
                                <FolderPlus size={14} /> New Folder
                            </button>
                            <div className="h-px bg-[var(--border-subtle)] my-1"></div>
                        </>
                    )}
                    
                    {contextMenu.type !== 'workspace' && (
                        <>
                            <button className="w-full text-left px-4 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer" onClick={() => { setDialog({ type: contextMenu.type === 'file' ? 'renameFile' : 'renameFolder', target: contextMenu.target }); setDialogInput(contextMenu.target.name); }}>
                                <Pencil size={14} /> Rename
                            </button>
                            <button className="w-full text-left px-4 py-1.5 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] flex items-center gap-2 cursor-pointer" onClick={() => { setDialog({ type: contextMenu.type === 'file' ? 'deleteFile' : 'deleteFolder', target: contextMenu.target }); }}>
                                <Trash2 size={14} /> Delete
                            </button>
                        </>
                    )}

                    {contextMenu.type === 'workspace' && (
                        <button className="w-full text-left px-4 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer" onClick={refreshWorkspace}>
                            <RefreshCw size={14} /> Refresh
                        </button>
                    )}
                </div>
            )}

            {/* Dialog Overlay */}
            {dialog && (
                <div 
                    className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-xs z-50 flex items-center justify-center p-4"
                    onClick={closeDialog}
                >
                    <div 
                        className="bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl shadow-2xl w-full max-w-sm p-5"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="font-semibold text-base mb-4">
                            {dialog.type === 'newFile' && 'Create New File'}
                            {dialog.type === 'newFolder' && 'Create New Folder'}
                            {dialog.type === 'renameFile' && 'Rename File'}
                            {dialog.type === 'renameFolder' && 'Rename Folder'}
                            {dialog.type === 'deleteFile' && 'Delete File?'}
                            {dialog.type === 'deleteFolder' && 'Delete Folder?'}
                        </h3>
                        
                        <form onSubmit={handleDialogSubmit}>
                            {dialog.type.startsWith('delete') ? (
                                <p className="text-[var(--text-secondary)] text-sm mb-4">
                                    Are you sure you want to delete <span className="font-semibold text-[var(--text-primary)]">"{dialog.target.name}"</span>?
                                    {dialog.type === 'deleteFolder' && ' This will permanently delete all contents.'}
                                    {hasUnsavedChanges(dialog.target) && ' WARNING: There are unsaved changes!'}
                                    <br/><br/>This action cannot be undone.
                                </p>
                            ) : (
                                <div className="mb-4">
                                    <input 
                                        autoFocus
                                        type="text" 
                                        disabled={isSubmitting}
                                        className="w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-lg px-3 py-2 text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)] disabled:opacity-50"
                                        value={dialogInput}
                                        onChange={(e) => setDialogInput(e.target.value)}
                                        placeholder="Name..."
                                    />
                                </div>
                            )}

                            {dialogError && <p className="text-[var(--status-error)] text-xs mb-3">{dialogError}</p>}

                            <div className="flex justify-end gap-2">
                                <button 
                                    type="button" 
                                    onClick={closeDialog} 
                                    disabled={isSubmitting}
                                    className="cursor-pointer px-4 py-2 text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-lg text-xs font-medium disabled:opacity-50 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit" 
                                    disabled={isSubmitting}
                                    className={`cursor-pointer px-4 py-2 text-white rounded-lg text-xs font-semibold disabled:opacity-50 transition-opacity ${dialog.type.startsWith('delete') ? 'bg-[var(--status-error)] hover:opacity-90' : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)]'}`}
                                >
                                    {isSubmitting 
                                        ? (dialog.type.startsWith('delete') ? 'Deleting...' : 'Saving...') 
                                        : (dialog.type.startsWith('delete') ? 'Delete' : 'Save')}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            </div>
        </aside>
    );
};

const FolderNode = ({
    folder,
    isRoot = false,
    onContextMenu,
    onTogglePin,
}: {
    folder: WorkspaceFolder;
    isRoot?: boolean;
    onContextMenu: (e: React.MouseEvent, type: any, target: any) => void;
    onTogglePin: (file: WorkspaceFile) => void;
}) => {
    const [isOpen, setIsOpen] = useState(isRoot);
    
    return (
        <div className="mb-0.5">
            {!isRoot && (
                <div 
                    className="flex items-center gap-1.5 p-1 rounded cursor-pointer hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] transition-colors"
                    onClick={() => setIsOpen(!isOpen)}
                    onContextMenu={(e) => onContextMenu(e, 'folder', folder)}
                >
                    {isOpen ? <ChevronDown size={14} className="text-[var(--text-muted)] shrink-0" /> : <ChevronRight size={14} className="text-[var(--text-muted)] shrink-0" />}
                    <Folder size={14} className="text-[var(--accent-primary)] shrink-0" />
                    <span className="text-sm truncate">{folder.name}</span>
                </div>
            )}
            
            {(isOpen || isRoot) && (
                <div className={isRoot ? "" : "ml-4 border-l border-[var(--border-subtle)] pl-1"}>
                    {folder.children.map((child) => 
                        'children' in child ? (
                            <FolderNode
                                key={child.path}
                                folder={child as WorkspaceFolder}
                                onContextMenu={onContextMenu}
                                onTogglePin={onTogglePin}
                            />
                        ) : (
                            <FileNode
                                key={child.path}
                                file={child as WorkspaceFile}
                                onContextMenu={onContextMenu}
                                onTogglePin={onTogglePin}
                            />
                        )
                    )}
                </div>
            )}
        </div>
    );
};

const FileNode = ({
    file,
    onContextMenu,
    onTogglePin,
}: {
    file: WorkspaceFile;
    onContextMenu: (e: React.MouseEvent, type: any, target: any) => void;
    onTogglePin: (file: WorkspaceFile) => void;
}) => {
    const { openTab, activeTabPath } = useWorkspaceStore();
    const isPinned = useContextStore((s) => s.isAttached(file.path));
    const isActive = activeTabPath === file.path;
    const adapter = formatRegistry.getAdapterForExtension(file.name);
    const isSupported = isContextSupportedFile(file.name);
    
    const handleOpen = () => {
        if (!adapter) {
            alert(`Unsupported file format: ${file.name}`);
            return;
        }
        openTab(file);
    };
    
    return (
        <div 
            className={`group flex items-center justify-between p-1 rounded cursor-pointer transition-colors ${
                isActive ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold' : 'hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            onClick={handleOpen}
            onContextMenu={(e) => onContextMenu(e, 'file', file)}
            title={file.path}
        >
            <div className="flex items-center gap-1.5 overflow-hidden flex-1 min-w-0">
                <FileText size={14} className={adapter ? "text-[var(--text-muted)] shrink-0" : "text-[var(--text-muted)]/50 shrink-0"} />
                <span className={`text-sm truncate ${adapter ? '' : 'italic opacity-70'}`}>{file.name}</span>
            </div>

            {isSupported && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin(file);
                    }}
                    className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
                        isPinned
                            ? 'text-[var(--accent-primary)] hover:opacity-80 bg-[var(--accent-subtle)] opacity-100'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-0 group-hover:opacity-100'
                    }`}
                    title={isPinned ? 'Pinned to AI context (Click to unpin)' : 'Pin to AI context'}
                    aria-label={isPinned ? `Unpin ${file.name} from AI context` : `Pin ${file.name} to AI context`}
                >
                    <Pin size={12} className={isPinned ? 'fill-[var(--accent-primary)]' : ''} />
                </button>
            )}
        </div>
    );
};





