/**
 * API client — the ONLY way viz-web talks to the platform (INV-6 API-first:
 * gateway routes only; a CI lint forbids other base URLs).
 */

import { useSession } from '../state/session';

export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public statusText: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { role, user } = useSession.getState();
  const res = await fetch(path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-demo-role': role,
      'x-demo-user': user,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const j = (await res.json()) as { message?: string };
      if (j.message) message = j.message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, res.statusText, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};
