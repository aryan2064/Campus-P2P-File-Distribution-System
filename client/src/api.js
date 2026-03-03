const DEFAULT_BASE_URL = "http://localhost:5001";

export async function http(baseUrl, method, path, body) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: isForm ? undefined : { "content-type": "application/json" },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined
  });
  if (!res.ok) {
    let msg = `${method} ${path} failed (${res.status})`;
    try {
      const err = await res.json();
      if (err.error) msg = err.error;
    } catch {
      // ignored
    }
    throw new Error(msg);
  }
  return res.json();
}

export function getDefaultBaseUrl() {
  return DEFAULT_BASE_URL;
}

export async function uploadFile(baseUrl, file) {
  const form = new FormData();
  form.append("file", file);
  return http(baseUrl, "POST", "/local/files/upload", form);
}
