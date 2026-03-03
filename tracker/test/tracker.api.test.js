const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const request = require("supertest");
const { createApp } = require("../src/app");
const { sha256Buffer } = require("../../shared/src/hash");
const { FileBackedTrackerStore } = require("../src/models/fileBackedTrackerStore");

function makeValidRegisterFileBody(peerId) {
  return {
    peerId,
    fileName: "notes.pdf",
    totalSize: 1024,
    pieceSize: 512,
    pieceHashes: [sha256Buffer(Buffer.from("piece-0")), sha256Buffer(Buffer.from("piece-1"))]
  };
}

test("rejects invalid register peer payload", async () => {
  const { app } = createApp();
  const res = await request(app).post("/api/peers/register").send({ host: "127.0.0.1", port: 99999 });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.error);
});

test("peer can register, heartbeat, and be visible in stats", async () => {
  const { app } = createApp();

  const reg = await request(app)
    .post("/api/peers/register")
    .send({ host: "127.0.0.1", port: 7001, nodeName: "node-a" });
  assert.equal(reg.statusCode, 200);
  assert.ok(reg.body.peerId);

  const hb = await request(app)
    .post("/api/peers/heartbeat")
    .send({ peerId: reg.body.peerId, uploadedBytes: 100, downloadedBytes: 50 });
  assert.equal(hb.statusCode, 200);

  const stats = await request(app).get("/api/stats");
  assert.equal(stats.statusCode, 200);
  assert.equal(stats.body.activePeers, 1);
  assert.equal(stats.body.totalUploadedBytes, 100);
  assert.equal(stats.body.totalDownloadedBytes, 50);
});

test("file registration and peer discovery lifecycle", async () => {
  const { app } = createApp();

  const seeder = await request(app)
    .post("/api/peers/register")
    .send({ host: "127.0.0.1", port: 7001, nodeName: "seed" });
  const leecher = await request(app)
    .post("/api/peers/register")
    .send({ host: "127.0.0.1", port: 7002, nodeName: "leech" });

  const fileReg = await request(app)
    .post("/api/files/register")
    .send(makeValidRegisterFileBody(seeder.body.peerId));
  assert.equal(fileReg.statusCode, 201);
  assert.ok(fileReg.body.fileId);
  assert.equal(fileReg.body.totalPieces, 2);

  const peers1 = await request(app)
    .get(`/api/files/${fileReg.body.fileId}/peers`)
    .query({ requesterPeerId: leecher.body.peerId });
  assert.equal(peers1.statusCode, 200);
  assert.equal(peers1.body.peers.length, 1);
  assert.equal(peers1.body.peers[0].isSeeder, true);

  const bitfieldUpdate = await request(app)
    .post(`/api/files/${fileReg.body.fileId}/bitfield`)
    .send({ peerId: leecher.body.peerId, bitfield: "10", isSeeder: false });
  assert.equal(bitfieldUpdate.statusCode, 200);

  const peers2 = await request(app)
    .get(`/api/files/${fileReg.body.fileId}/peers`)
    .query({ requesterPeerId: seeder.body.peerId });
  assert.equal(peers2.statusCode, 200);
  assert.equal(peers2.body.peers.length, 1);
  assert.equal(peers2.body.peers[0].peerId, leecher.body.peerId);
});

test("rejects bitfield updates with incorrect length", async () => {
  const { app } = createApp();

  const seeder = await request(app)
    .post("/api/peers/register")
    .send({ host: "127.0.0.1", port: 7001, nodeName: "seed" });
  const leecher = await request(app)
    .post("/api/peers/register")
    .send({ host: "127.0.0.1", port: 7002, nodeName: "leech" });
  const fileReg = await request(app)
    .post("/api/files/register")
    .send(makeValidRegisterFileBody(seeder.body.peerId));

  const badBitfield = await request(app)
    .post(`/api/files/${fileReg.body.fileId}/bitfield`)
    .send({ peerId: leecher.body.peerId, bitfield: "1", isSeeder: false });
  assert.equal(badBitfield.statusCode, 404);
});

test("file-backed tracker store persists and restores state", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tracker-store-"));
  const statePath = path.join(tmpDir, "state.json");
  const store = new FileBackedTrackerStore(statePath);
  const { app } = createApp({ store });

  const peer = await request(app)
    .post("/api/peers/register")
    .send({ host: "127.0.0.1", port: 7001, nodeName: "seed" });

  const fileReg = await request(app)
    .post("/api/files/register")
    .send(makeValidRegisterFileBody(peer.body.peerId));
  assert.equal(fileReg.statusCode, 201);

  const restoredStore = new FileBackedTrackerStore(statePath);
  assert.equal(restoredStore.files.size, 1);
  assert.equal(restoredStore.peers.size, 1);
  const restoredFile = restoredStore.getFile(fileReg.body.fileId);
  assert.equal(restoredFile.fileName, "notes.pdf");
});
