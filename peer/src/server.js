require('dotenv').config();
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { computeFileMetadata, iterateFilePieces } = require("./hashUtil");
const { PieceManager } = require("./pieceManager");
const trackerClient = require("./trackerClient");
const { PeerWire } = require("./peerWire");
const { DownloadManager } = require("./downloadManager");

const PEER_PORT = Number(process.env.PEER_PORT || 7001);
const CONTROL_PORT = Number(process.env.CONTROL_PORT || 5001);
const PIECE_SIZE = Number(process.env.PIECE_SIZE || 512 * 1024);
const PEER_DATA_DIR = process.env.PEER_DATA_DIR || path.join(process.cwd(), ".peer-data");
const UPLOAD_DIR = path.join(os.tmpdir(), "campus-p2p-uploads");
const HOST = process.env.PEER_HOST || getLocalIp() || "127.0.0.1";

const stats = {
  uploadedBytes: 0,
  downloadedBytes: 0
};

const app = express();
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({ dest: UPLOAD_DIR });
app.use(express.json({ limit: "5mb" }));
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  return next();
});

const pieceManager = new PieceManager(PEER_DATA_DIR);

let peerId = null;
let peerWire = null;
let downloader = null;
const fileOwnerTokens = new Map();

async function bootstrap() {
  const reg = await trackerClient.registerPeer({
    host: HOST,
    port: PEER_PORT,
    nodeName: os.hostname()
  });
  peerId = reg.peerId;

  peerWire = new PeerWire({
    localPeerId: peerId,
    localHost: HOST,
    localPort: PEER_PORT,
    pieceManager,
    stats
  });
  await peerWire.startServer(PEER_PORT);

  downloader = new DownloadManager({
    pieceManager,
    peerWire,
    trackerClient,
    peerId,
    stats,
    onFileComplete: async (fileId) => {
      try {
        if (!pieceManager.hasAssembledFile(fileId)) {
          pieceManager.assembleFile(fileId);
        }
      } catch (err) {
        console.error(`assemble failed for ${fileId}:`, err.message);
      }
    }
  });

  setInterval(async () => {
    try {
      await trackerClient.heartbeat({
        peerId,
        uploadedBytes: stats.uploadedBytes,
        downloadedBytes: stats.downloadedBytes
      });
    } catch {
      // heartbeat retries on next interval
    }
  }, 10000);
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "peer", peerId, host: HOST, port: PEER_PORT });
});

app.get("/local/files", async (_req, res) => {
  const files = await trackerClient.listFiles();
  res.json(files);
});

app.delete("/local/files/:fileId", async (req, res) => {
  const { fileId } = req.params;
  try {
    const requiredToken = fileOwnerTokens.get(fileId);
    const providedToken = req.body?.ownerToken;
    if (requiredToken && providedToken !== requiredToken) {
      return res.status(403).json({ error: "only sharing owner can stop sharing this file" });
    }
    downloader.stop(fileId);
    await trackerClient.removePeerFromFile(fileId, peerId);
    pieceManager.removeFileData(fileId);
    fileOwnerTokens.delete(fileId);
    return res.json({ ok: true, fileId });
  } catch (err) {
    console.error("local/files delete failed:", err.message);
    return res.status(400).json({ error: err.message || "failed to remove file" });
  }
});

async function registerAndSeedFile(filePath, fileNameOverride = null, ownerToken = null) {
  const computed = await computeFileMetadata(filePath, PIECE_SIZE);
  const finalFileName = fileNameOverride || computed.fileName;
  const registerResp = await trackerClient.registerFile({
    peerId,
    fileName: finalFileName,
    totalSize: computed.totalSize,
    pieceSize: computed.pieceSize,
    pieceHashes: computed.pieceHashes
  });

  const metadata = {
    fileId: registerResp.fileId,
    fileName: finalFileName,
    totalSize: computed.totalSize,
    pieceSize: computed.pieceSize,
    totalPieces: computed.totalPieces,
    pieceHashes: computed.pieceHashes
  };
  pieceManager.initFile(metadata);

  await iterateFilePieces(filePath, PIECE_SIZE, async (piece, pieceIndex) => {
    const ok = pieceManager.savePieceBuffer(metadata.fileId, pieceIndex, piece);
    if (!ok) {
      throw new Error(`seed piece hash mismatch at index ${pieceIndex}`);
    }
  });

  pieceManager.markSeeder(metadata.fileId);

  await trackerClient.updateBitfield(metadata.fileId, {
    peerId,
    bitfield: pieceManager.getBitfield(metadata.fileId),
    isSeeder: true
  });
  if (ownerToken) {
    fileOwnerTokens.set(metadata.fileId, ownerToken);
  }
  return { fileId: metadata.fileId, totalPieces: metadata.totalPieces };
}

app.post("/local/files/add", async (req, res) => {
  try {
    const { filePath } = req.body || {};
    if (!filePath) return res.status(400).json({ error: "filePath is required" });
    const seeded = await registerAndSeedFile(filePath);
    return res.status(201).json(seeded);
  } catch (err) {
    console.error("local/files/add failed:", err.message);
    return res.status(400).json({ error: err.message || "failed to add local file" });
  }
});

app.post("/local/files/upload", upload.single("file"), async (req, res) => {
  let uploadedPath = null;
  try {
    if (!req.file) return res.status(400).json({ error: "file is required" });
    uploadedPath = req.file.path;
    const ownerToken = crypto.randomUUID();
    const seeded = await registerAndSeedFile(
      uploadedPath,
      path.basename(req.file.originalname),
      ownerToken
    );
    return res.status(201).json({
      ...seeded,
      fileName: req.file.originalname,
      ownerToken
    });
  } catch (err) {
    console.error("local/files/upload failed:", err.message);
    return res.status(400).json({ error: err.message || "failed to upload file" });
  } finally {
    if (uploadedPath && fs.existsSync(uploadedPath)) {
      fs.unlinkSync(uploadedPath);
    }
  }
});

app.post("/local/downloads/start", async (req, res) => {
  const { fileId } = req.body || {};
  if (!fileId) return res.status(400).json({ error: "fileId is required" });
  const file = await trackerClient.getFile(fileId);
  pieceManager.initFile(file);
  downloader.start(fileId).catch(() => {});
  res.json({ ok: true, fileId });
});

app.get("/local/downloads/:fileId/status", async (req, res) => {
  const { fileId } = req.params;
  const entry = pieceManager.files.get(fileId);
  if (!entry) return res.status(404).json({ error: "unknown file" });
  const completed = pieceManager.completedCount(fileId);
  const pct = Number(((completed / entry.metadata.totalPieces) * 100).toFixed(2));
  res.json({
    fileId,
    fileName: entry.metadata.fileName,
    completedPieces: completed,
    totalPieces: entry.metadata.totalPieces,
    progressPercent: pct,
    isComplete: pieceManager.isComplete(fileId),
    assembledFile: pieceManager.hasAssembledFile(fileId),
    outputPath: pieceManager.getOutputPath(fileId),
    connectedPeers: peerWire.getConnectionsForFile(fileId).length,
    uploadedBytes: stats.uploadedBytes,
    downloadedBytes: stats.downloadedBytes
  });
});

app.post("/local/downloads/:fileId/assemble", async (req, res) => {
  const { fileId } = req.params;
  const entry = pieceManager.files.get(fileId);
  if (!entry) return res.status(404).json({ error: "unknown file" });
  if (!pieceManager.isComplete(fileId)) {
    return res.status(400).json({ error: "file download not complete" });
  }
  const outputPath = pieceManager.assembleFile(fileId);
  return res.json({ ok: true, fileId, outputPath });
});

app.get("/local/downloads/:fileId/file", async (req, res) => {
  const { fileId } = req.params;
  const entry = pieceManager.files.get(fileId);
  if (!entry) return res.status(404).json({ error: "unknown file" });
  if (!pieceManager.isComplete(fileId)) {
    return res.status(409).json({ error: "file is not complete yet" });
  }

  let outputPath = pieceManager.getOutputPath(fileId);
  if (!pieceManager.hasAssembledFile(fileId)) {
    outputPath = pieceManager.assembleFile(fileId);
  }
  return res.download(outputPath, entry.metadata.fileName);
});

app.get("/local/stats", (_req, res) => {
  const contributed = stats.uploadedBytes;
  const consumed = stats.downloadedBytes;
  const contributionScore = consumed === 0 ? 0 : Number((contributed / consumed).toFixed(3));
  res.json({
    peerId,
    host: HOST,
    p2pPort: PEER_PORT,
    uploadedBytes: contributed,
    downloadedBytes: consumed,
    contributionScore
  });
});

bootstrap()
  .then(() => {
    app.listen(CONTROL_PORT, () => {
      console.log(`Peer control API listening on ${CONTROL_PORT} (peerId=${peerId})`);
    });
  })
  .catch((err) => {
    console.error("Peer bootstrap failed:", err);
    process.exit(1);
  });

function getLocalIp() {
  const networks = os.networkInterfaces();
  for (const iface of Object.values(networks)) {
    for (const address of iface || []) {
      if (address.family === "IPv4" && !address.internal) return address.address;
    }
  }
  return null;
}

