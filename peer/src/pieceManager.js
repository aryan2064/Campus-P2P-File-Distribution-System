const fs = require("fs");
const path = require("path");
const { sha256Buffer } = require("../../shared/src/hash");

const PIECE_STATE = Object.freeze({
  NEEDED: "NEEDED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED"
});

class PieceManager {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.files = new Map();
    fs.mkdirSync(baseDir, { recursive: true });
  }

  initFile(metadata) {
    const fileDir = path.join(this.baseDir, metadata.fileId);
    const pieceDir = path.join(fileDir, "pieces");
    const manifestPath = path.join(fileDir, "manifest.json");
    fs.mkdirSync(pieceDir, { recursive: true });

    const states = new Array(metadata.totalPieces).fill(PIECE_STATE.NEEDED);
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (Array.isArray(manifest.states) && manifest.states.length === metadata.totalPieces) {
        for (let i = 0; i < manifest.states.length; i += 1) {
          states[i] = manifest.states[i];
        }
      }
    }

    this.files.set(metadata.fileId, {
      metadata,
      states,
      fileDir,
      pieceDir,
      manifestPath,
      outputPath: path.join(fileDir, metadata.fileName)
    });
    this.persistManifest(metadata.fileId);
  }

  ensureFile(fileId) {
    const entry = this.files.get(fileId);
    if (!entry) throw new Error(`unknown fileId ${fileId}`);
    return entry;
  }

  persistManifest(fileId) {
    const entry = this.ensureFile(fileId);
    fs.writeFileSync(
      entry.manifestPath,
      JSON.stringify(
        {
          fileId,
          fileName: entry.metadata.fileName,
          outputPath: entry.outputPath,
          states: entry.states,
          isComplete: this.isComplete(fileId),
          updatedAt: new Date().toISOString()
        },
        null,
        2
      )
    );
  }

  markSeeder(fileId) {
    const entry = this.ensureFile(fileId);
    for (let i = 0; i < entry.states.length; i += 1) {
      entry.states[i] = PIECE_STATE.COMPLETED;
    }
    this.persistManifest(fileId);
  }

  getBitfield(fileId) {
    const entry = this.ensureFile(fileId);
    return entry.states.map((s) => (s === PIECE_STATE.COMPLETED ? "1" : "0")).join("");
  }

  reserveNeededPiece(fileId, picker) {
    const entry = this.ensureFile(fileId);
    const idx = picker(entry.states);
    if (idx === -1 || entry.states[idx] !== PIECE_STATE.NEEDED) return -1;
    entry.states[idx] = PIECE_STATE.IN_PROGRESS;
    this.persistManifest(fileId);
    return idx;
  }

  markNeeded(fileId, pieceIndex) {
    const entry = this.ensureFile(fileId);
    if (entry.states[pieceIndex] !== PIECE_STATE.COMPLETED) {
      entry.states[pieceIndex] = PIECE_STATE.NEEDED;
      this.persistManifest(fileId);
    }
  }

  savePieceBuffer(fileId, pieceIndex, raw) {
    const entry = this.ensureFile(fileId);
    const expectedHash = entry.metadata.pieceHashes[pieceIndex];
    const actualHash = sha256Buffer(raw);
    if (actualHash !== expectedHash) {
      this.markNeeded(fileId, pieceIndex);
      return false;
    }

    const piecePath = path.join(entry.pieceDir, `${pieceIndex}.part`);
    fs.writeFileSync(piecePath, raw);
    entry.states[pieceIndex] = PIECE_STATE.COMPLETED;
    this.persistManifest(fileId);
    return true;
  }

  async savePiece(fileId, pieceIndex, base64Data) {
    const raw = Buffer.from(base64Data, "base64");
    return this.savePieceBuffer(fileId, pieceIndex, raw);
  }

  readPiece(fileId, pieceIndex) {
    const entry = this.ensureFile(fileId);
    if (entry.states[pieceIndex] !== PIECE_STATE.COMPLETED) return null;
    const piecePath = path.join(entry.pieceDir, `${pieceIndex}.part`);
    if (!fs.existsSync(piecePath)) return null;
    const raw = fs.readFileSync(piecePath);
    return {
      data: raw.toString("base64"),
      pieceHash: sha256Buffer(raw)
    };
  }

  isComplete(fileId) {
    const entry = this.ensureFile(fileId);
    return entry.states.every((s) => s === PIECE_STATE.COMPLETED);
  }

  completedCount(fileId) {
    const entry = this.ensureFile(fileId);
    return entry.states.filter((s) => s === PIECE_STATE.COMPLETED).length;
  }

  removeFileData(fileId) {
    const entry = this.files.get(fileId);
    if (entry && fs.existsSync(entry.fileDir)) {
      fs.rmSync(entry.fileDir, { recursive: true, force: true });
    }
    this.files.delete(fileId);
  }

  hasAssembledFile(fileId) {
    const entry = this.ensureFile(fileId);
    return fs.existsSync(entry.outputPath);
  }

  getOutputPath(fileId) {
    return this.ensureFile(fileId).outputPath;
  }

  assembleFile(fileId) {
    const entry = this.ensureFile(fileId);
    if (!this.isComplete(fileId)) {
      throw new Error(`cannot assemble incomplete file ${fileId}`);
    }

    const tmpPath = `${entry.outputPath}.tmp`;
    const fd = fs.openSync(tmpPath, "w");
    try {
      for (let i = 0; i < entry.metadata.totalPieces; i += 1) {
        const piecePath = path.join(entry.pieceDir, `${i}.part`);
        if (!fs.existsSync(piecePath)) {
          throw new Error(`missing piece ${i} for file ${fileId}`);
        }
        const pieceData = fs.readFileSync(piecePath);
        const expectedHash = entry.metadata.pieceHashes[i];
        if (sha256Buffer(pieceData) !== expectedHash) {
          throw new Error(`piece hash mismatch during assemble: ${i}`);
        }
        fs.writeSync(fd, pieceData);
      }
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(entry.outputPath)) {
      fs.unlinkSync(entry.outputPath);
    }
    fs.renameSync(tmpPath, entry.outputPath);
    this.persistManifest(fileId);
    return entry.outputPath;
  }
}

module.exports = {
  PieceManager,
  PIECE_STATE
};
