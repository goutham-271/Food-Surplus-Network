const BASE = import.meta.env.VITE_API_URL || "";
export const SOCKET_URL = BASE || undefined;

export async function api(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = localStorage.getItem("token");
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && token) {
    // Token expired or invalid: send the person back to the login screen.
    localStorage.clear();
    location.reload();
  }
  if (!res.ok) throw new Error(data.message || "Something went wrong. Please try again.");
  return data;
}

export const fmt = (iso) =>
  new Date(iso).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
