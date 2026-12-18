import axios from 'axios';
import { useAuthStore } from '../store/authStore';

/**
 * Where the FastAPI backend lives.
 *  - dev  -> same origin, Vite proxies /api to localhost:8000
 *  - prod -> VITE_API_URL if set, otherwise the deployed Render service
 */
const API_BASE: string =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ||
  (import.meta.env.DEV ? '/api/v1' : 'https://writeloop.onrender.com/api/v1');

export const api = axios.create({
  baseURL: API_BASE,
});

/** Default export kept for the existing pages. */
export default api;

/** Absolute origin of the API, e.g. https://writeloop.onrender.com */
export const apiOrigin: string = (() => {
  if (/^https?:\/\//i.test(API_BASE)) {
    try {
      return new URL(API_BASE).origin;
    } catch {
      return '';
    }
  }
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
})();

/**
 * Turn a backend-supplied path (video file, uploaded frame) into something a
 * browser can actually load from a different origin than the API.
 */
export function resolveApiUrl(path?: string | null): string {
  if (!path) return '';
  if (/^(https?:)?\/\//i.test(path)) return path;
  if (!path.startsWith('/')) return path;
  // Relative path served under the API prefix: the dev proxy already handles it.
  if (/^https?:\/\//i.test(API_BASE)) return `${apiOrigin}${path}`;
  return path;
}

/** FastAPI puts the human-readable problem in `detail`. */
export function apiError(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const detail = (err.response?.data as any)?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0];
      return `${first.loc?.slice(1).join('.') ?? 'input'}: ${first.msg ?? 'invalid'}`;
    }
    if (err.code === 'ERR_NETWORK') {
      return 'Cannot reach the WriteLoop API. Is the backend running?';
    }
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});
