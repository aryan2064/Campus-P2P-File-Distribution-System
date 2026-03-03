const { randomUUID } = require("crypto");
const { sha256Buffer } = require("../../../shared/src/hash");

class TrackerStore {
  constructor() {
    this.files = new Map();
    this.peers = new Map();
    this.peerFiles = new Map();
  }

  createPeer({ host, port, nodeName }) {
    const peerId = randomUUID();
    const peer = {
      peerId,
      host,
      port,
      nodeName: nodeName || null,
      lastHeartbeatAt: Date.now(),
      uploadedBytes: 0,
      downloadedBytes: 0
    };
    this.peers.set(peerId, peer);
    return peer;
  }

  getPeer(peerId) {
    return this.peers.get(peerId) || null;
  }

  updatePeerHeartbeat(peerId, { uploadedBytes, downloadedBytes }) {
    const peer = this.getPeer(peerId);
    if (!peer) return null;
    peer.lastHeartbeatAt = Date.now();
    peer.uploadedBytes = uploadedBytes ?? peer.uploadedBytes;
    peer.downloadedBytes = downloadedBytes ?? peer.downloadedBytes;
    return peer;
  }

  deletePeer(peerId) {
    this.peers.delete(peerId);
    for (const key of this.peerFiles.keys()) {
      if (key.startsWith(`${peerId}:`)) this.peerFiles.delete(key);
    }
  }

  createFile({ peerId, fileName, totalSize, pieceSize, pieceHashes }) {
    const fileId = randomUUID();
    const totalPieces = pieceHashes.length;
    const infoHash = sha256Buffer(
      Buffer.from(JSON.stringify({ fileName, totalSize, pieceSize, pieceHashes }))
    );
    const file = {
      fileId,
      fileName,
      totalSize,
      pieceSize,
      totalPieces,
      pieceHashes,
      infoHash,
      createdByPeerId: peerId,
      createdAt: new Date().toISOString()
    };
    this.files.set(fileId, file);
    return file;
  }

  getFile(fileId) {
    return this.files.get(fileId) || null;
  }

  listFiles() {
    return [...this.files.values()];
  }

  upsertPeerFile({ peerId, fileId, bitfield, isSeeder }) {
    const key = `${peerId}:${fileId}`;
    const entry = {
      peerId,
      fileId,
      bitfield,
      isSeeder: Boolean(isSeeder),
      lastReportedAt: Date.now()
    };
    this.peerFiles.set(key, entry);
    return entry;
  }

  deletePeerFile(peerId, fileId) {
    const key = `${peerId}:${fileId}`;
    return this.peerFiles.delete(key);
  }

  listPeerFilesForFile(fileId) {
    const rows = [];
    for (const entry of this.peerFiles.values()) {
      if (entry.fileId === fileId) rows.push(entry);
    }
    return rows;
  }

  deleteFile(fileId) {
    this.files.delete(fileId);
    for (const key of this.peerFiles.keys()) {
      if (key.endsWith(`:${fileId}`)) this.peerFiles.delete(key);
    }
  }

  exportState() {
    return {
      files: [...this.files.values()],
      peers: [...this.peers.values()],
      peerFiles: [...this.peerFiles.values()]
    };
  }

  importState(state) {
    this.files.clear();
    this.peers.clear();
    this.peerFiles.clear();

    for (const file of state.files || []) {
      this.files.set(file.fileId, file);
    }
    for (const peer of state.peers || []) {
      this.peers.set(peer.peerId, peer);
    }
    for (const entry of state.peerFiles || []) {
      this.peerFiles.set(`${entry.peerId}:${entry.fileId}`, entry);
    }
  }
}

module.exports = {
  TrackerStore
};
