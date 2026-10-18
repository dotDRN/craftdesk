const DEFAULT_BACKEND_ORIGIN =
    (typeof import.meta !== 'undefined' &&
        (import.meta as { env?: Record<string, string> }).env?.VITE_API_ORIGIN) ||
    'http://localhost:8000';

const BASE_URL = `${DEFAULT_BACKEND_ORIGIN.replace(/\/+$/, '')}/api`;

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
        const response = await fetch(`${BASE_URL}${endpoint}`);
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async post(endpoint: string, data?: any) {
        const response = await fetch(`${BASE_URL}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: data !== undefined ? JSON.stringify(data) : undefined
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async put(endpoint: string, data?: any) {
        const response = await fetch(`${BASE_URL}${endpoint}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: data ? JSON.stringify(data) : undefined
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    },
    async delete(endpoint: string) {
        const response = await fetch(`${BASE_URL}${endpoint}`, {
            method: 'DELETE'
        });
        if (!response.ok) throw new Error(await parseErrorResponse(response));
        return response.json();
    }
};
