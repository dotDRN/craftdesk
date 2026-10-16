import { useState, useEffect } from 'react';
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
import { browserFileSystemAdapter } from '../core/filesystem/BrowserFileSystemAdapter';

export const Sidebar = () => {
    const { rootFolder, rootHandle, openWorkspace, initWorkspace, requestPermission, refreshWorkspace, loading, error, createFile, createFolder, renameFile, renameFolder, deleteFile, deleteFolder } = useWorkspaceStore();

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

    useEffect(() => {
        initWorkspace();
    }, [initWorkspace]);

    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        document.addEventListener('click', handleClick);
        return () => document.removeEventListener('click', handleClick);
    }, []);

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
            const prefix = target.path + '/';
            return openTabs.some(t => t.path.startsWith(prefix) && t.isDirty);
        } else {
            // It's a file. Check if it is dirty in openTabs
            const tab = openTabs.find(t => t.path === target.path);
            return tab ? tab.isDirty : false;
        }
    };

    const handleDialogSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!dialog) return;
        
        setDialogError('');
        const val = dialogInput.trim();
        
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
                if (val === dialog.target.name) { setDialog(null); return; }
                let finalVal = val;
                if (!val.includes('.')) {
                    const oldExt = dialog.target.name.split('.').pop();
                    if (oldExt) finalVal += '.' + oldExt;
                }
                await renameFile(dialog.target, finalVal);
            } else if (dialog.type === 'renameFolder') {
                if (!val) throw new Error("Folder name cannot be empty.");
                if (val === dialog.target.name) { setDialog(null); return; }
                await renameFolder(dialog.target, val);
            } else if (dialog.type === 'deleteFile') {
                await deleteFile(dialog.target);
            } else if (dialog.type === 'deleteFolder') {
                await deleteFolder(dialog.target);
            }
            setDialog(null);
        } catch (err: any) {
            setDialogError(err.message);
        }
    };

    const handleTogglePin = async (file: WorkspaceFile) => {
        if (!isContextSupportedFile(file.name)) {
            alert(`Cannot attach binary or unsupported file: ${file.name}. Only text and markdown files are supported.`);
            return;
        }

        const contextStore = useContextStore.getState();
        if (contextStore.isAttached(file.path)) {
            contextStore.detachFile(file.path);
        } else {
            try {
                const openTab = useWorkspaceStore.getState().openTabs.find((t) => t.path === file.path);
                let content = '';
                if (openTab?.cleanSnapshot) {
                    content = openTab.cleanSnapshot;
                } else if (file.handle) {
                    const result = await browserFileSystemAdapter.readFile(file.handle);
                    content = result.content;
                }
                contextStore.attachFile(file.path, file.name, content);
            } catch (err: any) {
                console.error('Failed to attach file to context:', err);
                contextStore.setError(`Failed to read "${file.name}": ${err.message}`);
            }
        }
    };

    if (!rootFolder) {
        return (
            <div className="w-64 bg-gray-50 border-r border-gray-200 h-full flex flex-col p-4 items-center justify-center text-center">
                <FolderOpen size={48} className="text-gray-300 mb-4" />
                <p className="text-gray-500 mb-4 text-sm">No workspace opened.</p>
                <button 
                    onClick={openWorkspace}
                    disabled={loading}
                    className="px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 disabled:opacity-50"
                >
                    {loading ? 'Opening...' : 'Open Folder'}
                </button>
                {error && <p className="text-red-500 text-xs mt-4">{error}</p>}
                {rootHandle && error?.includes('Permission') && (
                    <button onClick={requestPermission} className="px-4 py-2 mt-2 bg-yellow-500 text-white rounded text-sm hover:bg-yellow-600">
                        Grant Permission
                    </button>
                )}
            </div>
        );
    }

    return (
        <div 
            className="w-64 bg-gray-50 border-r border-gray-200 h-full flex flex-col relative"
            onContextMenu={(e) => {
                if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('flex-1')) {
                    handleContextMenu(e, 'workspace', rootFolder);
                }
            }}
        >
            <div className="p-2 border-b border-gray-200 flex justify-between items-center bg-white shrink-0">
                <h2 className="font-semibold text-gray-700 text-xs uppercase tracking-wider truncate flex-1" title={rootFolder.name}>
                    {rootFolder.name}
                </h2>
                <div className="flex gap-1">
                    <button onClick={() => { setDialog({ type: 'newFile', target: rootFolder }); setDialogInput(''); }} className="p-1 text-gray-400 hover:text-blue-600 rounded hover:bg-gray-100" title="New File">
                        <FilePlus size={14} />
                    </button>
                    <button onClick={() => { setDialog({ type: 'newFolder', target: rootFolder }); setDialogInput(''); }} className="p-1 text-gray-400 hover:text-blue-600 rounded hover:bg-gray-100" title="New Folder">
                        <FolderPlus size={14} />
                    </button>
                    <button onClick={refreshWorkspace} className="p-1 text-gray-400 hover:text-blue-600 rounded hover:bg-gray-100" title="Refresh">
                        <RefreshCw size={14} />
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
                <FolderNode 
                    folder={rootFolder} 
                    isRoot={true} 
                    onContextMenu={handleContextMenu}
                    onTogglePin={handleTogglePin}
                />
            </div>

            {/* Context Menu Overlay */}
            {contextMenu && (
                <div 
                    className="fixed bg-white border border-gray-200 shadow-lg rounded py-1 z-50 text-sm min-w-[150px]"
                    style={{ top: contextMenu.y, left: contextMenu.x }}
                >
                    {contextMenu.type === 'file' && (
                        <>
                            <button
                                className="w-full text-left px-4 py-1.5 hover:bg-purple-50 hover:text-purple-700 flex items-center gap-2"
                                onClick={() => {
                                    handleTogglePin(contextMenu.target);
                                    setContextMenu(null);
                                }}
                            >
                                <Pin
                                    size={14}
                                    className={
                                        useContextStore.getState().isAttached(contextMenu.target.path)
                                            ? 'fill-purple-600 text-purple-600'
                                            : 'text-gray-500'
                                    }
                                />
                                {useContextStore.getState().isAttached(contextMenu.target.path)
                                    ? 'Unpin from AI Context'
                                    : 'Pin to AI Context'}
                            </button>
                            <div className="h-px bg-gray-200 my-1"></div>
                        </>
                    )}

                    {(contextMenu.type === 'folder' || contextMenu.type === 'workspace') && (
                        <>
                            <button className="w-full text-left px-4 py-1.5 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2" onClick={() => { setDialog({ type: 'newFile', target: contextMenu.target }); setDialogInput(''); }}>
                                <FilePlus size={14} /> New File
                            </button>
                            <button className="w-full text-left px-4 py-1.5 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2" onClick={() => { setDialog({ type: 'newFolder', target: contextMenu.target }); setDialogInput(''); }}>
                                <FolderPlus size={14} /> New Folder
                            </button>
                            <div className="h-px bg-gray-200 my-1"></div>
                        </>
                    )}
                    
                    {contextMenu.type !== 'workspace' && (
                        <>
                            <button className="w-full text-left px-4 py-1.5 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2" onClick={() => { setDialog({ type: contextMenu.type === 'file' ? 'renameFile' : 'renameFolder', target: contextMenu.target }); setDialogInput(contextMenu.target.name); }}>
                                <Pencil size={14} /> Rename
                            </button>
                            <button className="w-full text-left px-4 py-1.5 text-red-600 hover:bg-red-50 flex items-center gap-2" onClick={() => { setDialog({ type: contextMenu.type === 'file' ? 'deleteFile' : 'deleteFolder', target: contextMenu.target }); }}>
                                <Trash2 size={14} /> Delete
                            </button>
                        </>
                    )}

                    {contextMenu.type === 'workspace' && (
                        <button className="w-full text-left px-4 py-1.5 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2" onClick={refreshWorkspace}>
                            <RefreshCw size={14} /> Refresh
                        </button>
                    )}
                </div>
            )}

            {/* Dialog Overlay */}
            {dialog && (
                <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-sm p-4">
                        <h3 className="font-semibold text-lg mb-4">
                            {dialog.type === 'newFile' && 'Create New File'}
                            {dialog.type === 'newFolder' && 'Create New Folder'}
                            {dialog.type === 'renameFile' && 'Rename File'}
                            {dialog.type === 'renameFolder' && 'Rename Folder'}
                            {dialog.type === 'deleteFile' && 'Delete File?'}
                            {dialog.type === 'deleteFolder' && 'Delete Folder?'}
                        </h3>
                        
                        <form onSubmit={handleDialogSubmit}>
                            {dialog.type.startsWith('delete') ? (
                                <p className="text-gray-600 text-sm mb-4">
                                    Are you sure you want to delete <span className="font-semibold">"{dialog.target.name}"</span>?
                                    {dialog.type === 'deleteFolder' && ' This will permanently delete all contents.'}
                                    {hasUnsavedChanges(dialog.target) && ' WARNING: There are unsaved changes!'}
                                    <br/><br/>This action cannot be undone.
                                </p>
                            ) : (
                                <div className="mb-4">
                                    <input 
                                        autoFocus
                                        type="text" 
                                        className="w-full border border-gray-300 rounded px-3 py-2 focus:outline-none focus:border-blue-500"
                                        value={dialogInput}
                                        onChange={(e) => setDialogInput(e.target.value)}
                                        placeholder="Name..."
                                    />
                                    {dialogError && <p className="text-red-500 text-xs mt-2">{dialogError}</p>}
                                </div>
                            )}

                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setDialog(null)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded text-sm font-medium">
                                    Cancel
                                </button>
                                <button type="submit" className={`px-4 py-2 text-white rounded text-sm font-medium ${dialog.type.startsWith('delete') ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
                                    {dialog.type.startsWith('delete') ? 'Delete' : 'Save'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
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
                    className="flex items-center gap-1.5 p-1 rounded cursor-pointer hover:bg-gray-200 text-gray-700"
                    onClick={() => setIsOpen(!isOpen)}
                    onContextMenu={(e) => onContextMenu(e, 'folder', folder)}
                >
                    {isOpen ? <ChevronDown size={14} className="text-gray-500 shrink-0" /> : <ChevronRight size={14} className="text-gray-500 shrink-0" />}
                    <Folder size={14} className="text-blue-500 shrink-0" />
                    <span className="text-sm truncate">{folder.name}</span>
                </div>
            )}
            
            {(isOpen || isRoot) && (
                <div className={isRoot ? "" : "ml-4 border-l border-gray-200 pl-1"}>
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
            className={`group flex items-center justify-between p-1 rounded cursor-pointer ${
                isActive ? 'bg-blue-100 text-blue-800' : 'hover:bg-gray-200 text-gray-600'
            }`}
            onClick={handleOpen}
            onContextMenu={(e) => onContextMenu(e, 'file', file)}
            title={file.path}
        >
            <div className="flex items-center gap-1.5 overflow-hidden flex-1 min-w-0">
                <FileText size={14} className={adapter ? "text-gray-500 shrink-0" : "text-gray-300 shrink-0"} />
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
                            ? 'text-purple-600 hover:text-purple-700 bg-purple-100 hover:bg-purple-200 opacity-100'
                            : 'text-gray-400 hover:text-gray-600 opacity-0 group-hover:opacity-100'
                    }`}
                    title={isPinned ? 'Pinned to AI context (Click to unpin)' : 'Pin to AI context'}
                    aria-label={isPinned ? `Unpin ${file.name} from AI context` : `Pin ${file.name} to AI context`}
                >
                    <Pin size={12} className={isPinned ? 'fill-purple-600' : ''} />
                </button>
            )}
        </div>
    );
};





