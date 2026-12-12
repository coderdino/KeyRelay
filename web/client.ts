export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export async function api<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  if (!response.ok) throw new ApiError(response.status, result.error, result.code);
  return result;
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
export const localTime = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
