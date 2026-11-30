// Thin wrappers around the JSON API.

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function detailText(detail) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg || JSON.stringify(d)).join("; ");
  return JSON.stringify(detail);
}

async function request(method, url, { json, form } = {}) {
  const init = { method, headers: {} };
  if (json !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(json);
  } else if (form) {
    init.body = form;
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError("Cannot reach the SheetViewer server. Is it still running?", 0);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = data && data.detail ? detailText(data.detail) : `${res.status} ${res.statusText}`;
    throw new ApiError(msg, res.status);
  }
  return data;
}

const enc = encodeURIComponent;

export const api = {
  session: () => request("GET", "/api/session"),
  layouts: () => request("GET", "/api/layouts"),
  getLayout: (name) => request("GET", `/api/layouts/${enc(name)}`),
  saveLayout: (name, layout, overwrite = false) =>
    request("PUT", `/api/layouts/${enc(name)}?overwrite=${overwrite}`, { json: layout }),
  deleteLayout: (name) => request("DELETE", `/api/layouts/${enc(name)}`),
  upload: (file) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request("POST", "/api/files", { form });
  },
  fileInfo: (id) => request("GET", `/api/files/${enc(id)}`),
  raw: (id, sheet, limit = 200) => request("GET", `/api/files/${enc(id)}/sheets/${enc(sheet)}/raw?limit=${limit}`),
  view: (id, sheet, body) => request("POST", `/api/files/${enc(id)}/sheets/${enc(sheet)}/view`, { json: body }),
};
