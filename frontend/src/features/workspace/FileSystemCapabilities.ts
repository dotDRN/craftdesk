import { isDesktopRuntime } from '../../core/filesystem/IFileSystemAdapter';

export interface FileSystemCapabilities {
    directoryPicker: boolean;
    filePicker: boolean;
    saveFilePicker: boolean;
    isSecureContext: boolean;
    supported: boolean;
    isDesktop?: boolean;
    reason?: string;
}

export const getFileSystemCapabilities = (): FileSystemCapabilities => {
    if (isDesktopRuntime()) {
        return {
            directoryPicker: true,
            filePicker: true,
            saveFilePicker: true,
            isSecureContext: true,
            supported: true,
            isDesktop: true,
        };
    }

    const isSecureContext = window.isSecureContext === true;
    const directoryPicker = 'showDirectoryPicker' in window;
    const filePicker = 'showOpenFilePicker' in window;
    const saveFilePicker = 'showSaveFilePicker' in window;
    
    const supported = isSecureContext && directoryPicker && saveFilePicker;
    
    let reason = undefined;
    if (!isSecureContext) {
        reason = "File system access requires a secure context (HTTPS or localhost). Please ensure you are not accessing the app via an insecure IP address.";
    } else if (!directoryPicker || !saveFilePicker) {
        reason = "File system access is currently unavailable in this browser. Check your browser's filesystem permissions or File System Access API settings.";
    }

    return {
        directoryPicker,
        filePicker,
        saveFilePicker,
        isSecureContext,
        supported,
        isDesktop: false,
        reason
    };
};
