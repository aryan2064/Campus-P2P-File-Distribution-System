function detectDefaultBaseUrl() {
  if (typeof window === "undefined") return "http://localhost:5001";
  const host = window.location.hostname || "localhost";
  return `http://${host}:5001`;
}

export async function http(baseUrl, method, path, body) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const headers = {};
  if (body && !isForm) {
    headers["content-type"] = "application/json";
  }
  const target = `${baseUrl}${path}`;

  let res;
  try {
    res = await fetch(target, {
      method,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined
    });
  } catch (err) {
    const wrapped = new Error(`${method} ${target} failed: ${err.message}`);
    wrapped.cause = err;
    throw wrapped;
  }

  if (!res.ok) {
    let msg = `${method} ${path} failed (${res.status})`;
    try {
      const err = await res.json();
      if (err.error) msg = err.error;
    } catch {
      // ignored
    }
    const wrapped = new Error(msg);
    wrapped.status = res.status;
    wrapped.path = path;
    wrapped.method = method;
    throw wrapped;
  }

  return res.json();
}

export function getDefaultBaseUrl() {
  return detectDefaultBaseUrl();
}

export async function uploadFile(baseUrl, file) {
  const form = new FormData();
  form.append("file", file);
  return http(baseUrl, "POST", "/local/files/upload", form);
}
