import { useEffect, useState } from 'react';
import { useProjectStore } from '../store/useProjectStore';
import { Folder, FileText, Plus, ChevronRight, ChevronDown } from 'lucide-react';

export const Sidebar = () => {
    const { projects, activeProject, fetchProjects, selectProject, createProject, createDocument, openDocument } = useProjectStore();
    const [newProjectName, setNewProjectName] = useState('');
    const [isCreatingProject, setIsCreatingProject] = useState(false);
    
    const [newDocTitle, setNewDocTitle] = useState('');
    const [isCreatingDoc, setIsCreatingDoc] = useState(false);

    useEffect(() => {
        fetchProjects();
    }, [fetchProjects]);

    const handleCreateProject = async (e: React.FormEvent) => {
        e.preventDefault();
        if (newProjectName.trim()) {
            await createProject(newProjectName);
            setNewProjectName('');
            setIsCreatingProject(false);
        }
    };

    const handleCreateDoc = async (e: React.FormEvent) => {
        e.preventDefault();
        if (newDocTitle.trim()) {
            await createDocument(newDocTitle);
            setNewDocTitle('');
            setIsCreatingDoc(false);
        }
    };

    return (
        <div className="w-64 bg-gray-50 border-r border-gray-200 h-full flex flex-col">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-white">
                <h2 className="font-semibold text-gray-700">Explorer</h2>
                <button onClick={() => setIsCreatingProject(!isCreatingProject)} className="text-gray-500 hover:text-blue-600">
                    <Plus size={18} />
                </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
                {isCreatingProject && (
                    <form onSubmit={handleCreateProject} className="mb-2 px-2">
                        <input
                            autoFocus
                            type="text"
                            placeholder="Project Name..."
                            className="w-full text-sm p-1 border rounded"
                            value={newProjectName}
                            onChange={(e) => setNewProjectName(e.target.value)}
                            onBlur={() => setIsCreatingProject(false)}
                        />
                    </form>
                )}

                {projects.length === 0 && !isCreatingProject && (
                    <div className="p-4 text-center text-sm text-gray-500 italic">
                        No projects found.
                    </div>
                )}

                {projects.map((project) => (
                    <div key={project.id} className="mb-1">
                        <div 
                            className={`flex items-center gap-2 p-2 rounded cursor-pointer ${activeProject?.id === project.id ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-100 text-gray-700'}`}
                            onClick={() => selectProject(project.id)}
                        >
                            {activeProject?.id === project.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <Folder size={16} className={activeProject?.id === project.id ? 'text-blue-500' : 'text-gray-400'} />
                            <span className="text-sm font-medium truncate">{project.name}</span>
                        </div>

                        {activeProject?.id === project.id && (
                            <div className="ml-6 mt-1 space-y-1">
                                {activeProject.documents?.map((doc) => (
                                    <div 
                                        key={doc.id} 
                                        className="flex items-center gap-2 p-1.5 rounded cursor-pointer hover:bg-gray-200 text-gray-600"
                                        onClick={() => openDocument(doc)}
                                    >
                                        <FileText size={14} className="text-gray-400" />
                                        <span className="text-sm truncate">{doc.title}</span>
                                    </div>
                                ))}
                                
                                {isCreatingDoc ? (
                                    <form onSubmit={handleCreateDoc} className="px-1 py-1">
                                        <input
                                            autoFocus
                                            type="text"
                                            placeholder="Doc Title..."
                                            className="w-full text-sm p-1 border rounded"
                                            value={newDocTitle}
                                            onChange={(e) => setNewDocTitle(e.target.value)}
                                            onBlur={() => setIsCreatingDoc(false)}
                                        />
                                    </form>
                                ) : (
                                    <div 
                                        className="flex items-center gap-2 p-1.5 rounded cursor-pointer hover:bg-gray-200 text-gray-500"
                                        onClick={() => setIsCreatingDoc(true)}
                                    >
                                        <Plus size={14} />
                                        <span className="text-xs italic">New Document</span>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};
