const INITIAL_BACKEND_ORIGIN =
    (typeof import.meta !== 'undefined' &&
        (import.meta as { env?: Record<string, string> }).env?.VITE_API_ORIGIN) ||
    'http://127.0.0.1:8000';

let runtimeApiOrigin = INITIAL_BACKEND_ORIGIN.replace(/\/+$/, '');

export function getApiOrigin(): string {
    return runtimeApiOrigin;
}

export function setApiOrigin(origin: string): void {
    const trimmed = origin?.trim();
    if (trimmed) {
        runtimeApiOrigin = trimmed.replace(/\/+$/, '');
    }
}

function getBaseUrl(): string {
    return `${runtimeApiOrigin}/api`;
}

async function parseErrorResponse(response: Response): Promise<string> {
    try {
        const text = await response.text();
        try {
            const json = JSON.parse(text);
            if (typeof json.detail === 'string') return json.detail;
            if (typeof json.message === 'string') return json.message;
        } catch {
            // Not JSON
        }
        return text || `HTTP ${response.status}: ${response.statusText}`;
    } catch {
        return `HTTP ${response.status}: ${response.statusText}`;
    }
}

export const apiClient = {
    async get(endpoint: string) {
        const response = await fetch(`${getBaseUrl()}${endpoint}`);
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async post(endpoint: string, data?: any) {
        const response = await fetch(`${getBaseUrl()}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: data !== undefined ? JSON.stringify(data) : undefined
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async put(endpoint: string, data?: any) {
        const response = await fetch(`${getBaseUrl()}${endpoint}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: data ? JSON.stringify(data) : undefined
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async patch(endpoint: string, data?: any) {
        const response = await fetch(`${getBaseUrl()}${endpoint}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: data !== undefined ? JSON.stringify(data) : undefined
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async delete(endpoint: string) {
        const response = await fetch(`${getBaseUrl()}${endpoint}`, {
            method: 'DELETE'
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    }
};
