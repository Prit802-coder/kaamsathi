// Backend integration point.
// Set VITE_API_BASE_URL in .env when your backend is ready.
// Until then, the prototype uses browser localStorage and sample data.

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL as string | undefined;

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (!API_BASE_URL) {
    throw new Error("Backend URL is not configured. The prototype is currently using local demo data.");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers
    }
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

// Suggested integration endpoints for the backend team:
// GET    /api/entries
// POST   /api/entries
// PATCH  /api/entries/:id
// POST   /api/entries/:id/share
// GET    /api/shared-records
// PATCH  /api/shared-records/:id/status
// GET    /api/payments
// POST   /api/payments
// GET    /api/agreements
// POST   /api/agreements
// GET    /api/availability
// POST   /api/availability
// GET    /api/opportunities
