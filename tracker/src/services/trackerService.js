const HEARTBEAT_INTERVAL_SEC = 10;
const PEER_TTL_MS = HEARTBEAT_INTERVAL_SEC * 3 * 1000;

class TrackerService {
  constructor(store) {
    this.store = store;
  }

  registerPeer({ host, port, nodeName }) {
    const peer = this.store.createPeer({ host, port, nodeName });
    return {
      peerId: peer.peerId,
      heartbeatIntervalSec: HEARTBEAT_INTERVAL_SEC
    };
  }

  heartbeat({ peerId, uploadedBytes, downloadedBytes }) {
    const peer = this.store.updatePeerHeartbeat(peerId, { uploadedBytes, downloadedBytes });
    return Boolean(peer);
  }

  removePeer(peerId) {
    this.store.deletePeer(peerId);
  }

  evictDeadPeers() {
    const now = Date.now();
    for (const peer of this.store.peers.values()) {
      if (now - peer.lastHeartbeatAt > PEER_TTL_MS) {
        this.removePeer(peer.peerId);
      }
    }
  }

  registerFile({ peerId, fileName, totalSize, pieceSize, pieceHashes }) {
    const peer = this.store.getPeer(peerId);
    if (!peer) return null;
    const file = this.store.createFile({ peerId, fileName, totalSize, pieceSize, pieceHashes });
    this.store.upsertPeerFile({
      peerId,
      fileId: file.fileId,
      bitfield: "1".repeat(file.totalPieces),
      isSeeder: true
    });
    return file;
  }

  listFiles() {
    return this.store.listFiles().map((file) => ({
      fileId: file.fileId,
      fileName: file.fileName,
      totalSize: file.totalSize,
      pieceSize: file.pieceSize,
      totalPieces: file.totalPieces,
      infoHash: file.infoHash,
      peerCount: this.getPeersForFile(file.fileId).length
    }));
  }

  getFile(fileId) {
    return this.store.getFile(fileId);
  }

  updateBitfield({ peerId, fileId, bitfield, isSeeder }) {
    if (!this.store.getPeer(peerId)) return false;
    const file = this.store.getFile(fileId);
    if (!file) return false;
    if (bitfield.length !== file.totalPieces) return false;
    this.store.upsertPeerFile({ peerId, fileId, bitfield, isSeeder });
    return true;
  }

  removePeerFromFile({ peerId, fileId }) {
    if (!this.store.getPeer(peerId)) return false;
    const file = this.store.getFile(fileId);
    if (!file) return false;
    this.store.deletePeerFile(peerId, fileId);
    if (this.store.listPeerFilesForFile(fileId).length === 0) {
      this.store.deleteFile(fileId);
    }
    return true;
  }

  getPeersForFile(fileId, requesterPeerId = null) {
    const entries = this.store.listPeerFilesForFile(fileId);
    const peers = [];
    for (const entry of entries) {
      if (requesterPeerId && requesterPeerId === entry.peerId) continue;
      const peer = this.store.getPeer(entry.peerId);
      if (!peer) continue;
      peers.push({
        peerId: peer.peerId,
        host: peer.host,
        port: peer.port,
        bitfield: entry.bitfield,
        isSeeder: entry.isSeeder,
        uploadedBytes: peer.uploadedBytes,
        downloadedBytes: peer.downloadedBytes
      });
    }
    return peers;
  }

  getStats() {
    const activePeers = this.store.peers.size;
    const totalFiles = this.store.files.size;
    const totalSwarms = new Set([...this.store.peerFiles.values()].map((p) => p.fileId)).size;
    let totalUploadedBytes = 0;
    let totalDownloadedBytes = 0;

    for (const peer of this.store.peers.values()) {
      totalUploadedBytes += peer.uploadedBytes;
      totalDownloadedBytes += peer.downloadedBytes;
    }

    return {
      activePeers,
      totalFiles,
      totalSwarms,
      totalUploadedBytes,
      totalDownloadedBytes
    };
  }
}

module.exports = {
  TrackerService,
  HEARTBEAT_INTERVAL_SEC
};
