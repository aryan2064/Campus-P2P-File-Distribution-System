const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { sha256Buffer } = require("../../shared/src/hash");
const { PieceManager } = require("../src/pieceManager");

function makeMetadata(fileId, fileName, chunks) {
  const pieceHashes = chunks.map((c) => sha256Buffer(Buffer.from(c)));
  return {
    fileId,
    fileName,
    totalSize: chunks.reduce((a, c) => a + Buffer.byteLength(c), 0),
    pieceSize: 4,
    totalPieces: chunks.length,
    pieceHashes
  };
}

test("saves pieces, verifies hashes, and assembles final file", async () => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "peer-piece-manager-"));
  const manager = new PieceManager(baseDir);
  const chunks = ["abcd", "efgh", "ijkl"];
  const metadata = makeMetadata("file-1", "notes.txt", chunks);
  manager.initFile(metadata);

  for (let i = 0; i < chunks.length; i += 1) {
    const ok = await manager.savePiece(metadata.fileId, i, Buffer.from(chunks[i]).toString("base64"));
    assert.equal(ok, true);
  }
  assert.equal(manager.isComplete(metadata.fileId), true);

  const outputPath = manager.assembleFile(metadata.fileId);
  assert.equal(fs.existsSync(outputPath), true);
  const assembled = fs.readFileSync(outputPath, "utf8");
  assert.equal(assembled, "abcdefghijkl");
});

test("rejects invalid piece data and keeps piece needed", async () => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "peer-piece-manager-"));
  const manager = new PieceManager(baseDir);
  const chunks = ["abcd", "efgh"];
  const metadata = makeMetadata("file-2", "data.txt", chunks);
  manager.initFile(metadata);

  const ok = await manager.savePiece(metadata.fileId, 0, Buffer.from("xxxx").toString("base64"));
  assert.equal(ok, false);
  assert.equal(manager.getBitfield(metadata.fileId), "00");
});
