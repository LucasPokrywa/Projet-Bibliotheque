export const API = process.env.EXPO_PUBLIC_API_URL || 'https://api.bibliotheque.lucaspokrywa.site';
export type Book = { id: number; livre_id: number; titre: string; auteur: string; isbn: string | null; lu: boolean };
export type FoundBook = { id: number; title: string; authors: string[] };
export type CoverResult = {
  title: string;
  authors: string[];
  verified: boolean;
  timings?: { imageToTextMs: number | null; googleBooksMs: number | null };
  existing: { id: number; isbn: string | null }[];
  confirmation: string;
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const startedAt = __DEV__ ? performance.now() : 0;
  let status: number | undefined;
  try {
    const multipart = body instanceof FormData;
    const response = await fetch(`${API}/v1${path}`, {
      method, credentials: 'include',
      headers: body && !multipart ? { 'Content-Type': 'application/json' } : undefined,
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
    });
    status = response.status;
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new ApiError(status, typeof error?.detail === 'string' ? error.detail :
        status === 401 ? 'Session expirée. Reconnectez-vous.' :
        status === 409 ? 'Ce livre est déjà dans votre bibliothèque.' :
        status === 404 ? 'Aucun livre trouvé pour cet ISBN.' :
        status === 429 ? 'Trop de requêtes. Réessayez plus tard.' : 'Une erreur est survenue.');
    }
    return status === 204 ? undefined as T : (await response.json()) as T;
  } finally {
    if (__DEV__) {
      const duration = Math.round(performance.now() - startedAt);
      const outcome = status === undefined ? 'sans réponse HTTP' : `HTTP ${status}`;
      console.log(`[API] ${method} /v1${path.split('?')[0]} · ${outcome} · ${duration} ms`);
    }
  }
}
