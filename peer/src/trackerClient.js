const TRACKER_URL = process.env.TRACKER_URL || "http://localhost:4000";

async function request(method, path, body) {
  const res = await fetch(`${TRACKER_URL}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    throw new Error(`${method} ${path} failed: ${res.status}`);
  }
  return res.json();
}

async function registerPeer({ host, port, nodeName }) {
  return request("POST", "/api/peers/register", { host, port, nodeName });
}

async function heartbeat({ peerId, uploadedBytes, downloadedBytes }) {
  return request("POST", "/api/peers/heartbeat", { peerId, uploadedBytes, downloadedBytes });
}

async function registerFile(metadata) {
  return request("POST", "/api/files/register", metadata);
}

async function listFiles() {
  return request("GET", "/api/files");
}

async function getFile(fileId) {
  return request("GET", `/api/files/${fileId}`);
}

async function getFilePeers(fileId, requesterPeerId) {
  return request("GET", `/api/files/${fileId}/peers?requesterPeerId=${requesterPeerId}`);
}

async function updateBitfield(fileId, payload) {
  return request("POST", `/api/files/${fileId}/bitfield`, payload);
}

async function removePeerFromFile(fileId, peerId) {
  return request("DELETE", `/api/files/${fileId}/peers/${peerId}`);
}

module.exports = {
  registerPeer,
  heartbeat,
  registerFile,
  listFiles,
  getFile,
  getFilePeers,
  updateBitfield,
  removePeerFromFile
};
