const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

const REQUESTED_TRACKER_PORT = Number(process.env.BENCH_TRACKER_PORT || 4100);
const REQUESTED_BASE_PEER_PORT = Number(process.env.BENCH_BASE_PEER_PORT || 7101);
const REQUESTED_BASE_CONTROL_PORT = Number(process.env.BENCH_BASE_CONTROL_PORT || 5101);
const PEER_COUNT = Number(process.env.BENCH_PEER_COUNT || 3);
const POLL_MS = Number(process.env.BENCH_POLL_MS || 1500);
const TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MS || 120000);
const BENCH_PEER_HOST = process.env.BENCH_PEER_HOST || "127.0.0.1";

function psSpawn(command, args, env = {}) {
  return spawn(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"]
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on("error", () => resolve(false));
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
  });
}

async function findFreePort(startPort, maxScan = 2000) {
  for (let p = startPort; p < startPort + maxScan; p += 1) {
    if (await isPortFree(p)) return p;
  }
  throw new Error(`no free port found near ${startPort}`);
}

async function findFreeRange(startPort, size, maxAttempts = 400) {
  let base = startPort;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let ok = true;
    for (let i = 0; i < size; i += 1) {
      if (!(await isPortFree(base + i))) {
        ok = false;
        break;
      }
    }
    if (ok) return base;
    base += 10;
  }
  throw new Error(`no free port range of size ${size} found near ${startPort}`);
}

async function httpJson(url, method = "GET", body) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`${method} ${url} failed ${res.status}: ${t}`);
  }
  return res.json();
}

async function waitForHealth(url, label, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await httpJson(url);
      return;
    } catch {
      await sleep(400);
    }
  }
  throw new Error(`${label} did not become healthy: ${url}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function toMB(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(2));
}

function killTree(proc) {
  if (!proc || proc.killed) return;
  try {
    proc.kill("SIGTERM");
  } catch {
    // ignored
  }
}

(async () => {
  const processes = [];
  const scenarioStartedAt = Date.now();

  const trackerPort = await findFreePort(REQUESTED_TRACKER_PORT);
  const basePeerPort = await findFreeRange(REQUESTED_BASE_PEER_PORT, PEER_COUNT);
  const baseControlPort = await findFreeRange(REQUESTED_BASE_CONTROL_PORT, PEER_COUNT);

  console.log(
    `Using ports tracker=${trackerPort}, peerBase=${basePeerPort}, controlBase=${baseControlPort}`
  );

  try {
    const tracker = psSpawn("node", ["tracker/src/server.js"], {
      TRACKER_PORT: String(trackerPort),
      TRACKER_STORE: "memory"
    });
    processes.push(tracker);

    tracker.stdout.on("data", (d) => process.stdout.write(`[tracker] ${d}`));
    tracker.stderr.on("data", (d) => process.stderr.write(`[tracker:err] ${d}`));

    await waitForHealth(`http://localhost:${trackerPort}/health`, "tracker");

    const trackerUrl = `http://localhost:${trackerPort}`;
    const peers = [];

    for (let i = 0; i < PEER_COUNT; i += 1) {
      const peerPort = basePeerPort + i;
      const controlPort = baseControlPort + i;
      const dataDir = path.join(os.tmpdir(), `campus-p2p-bench-peer-${i + 1}`);
      fs.mkdirSync(dataDir, { recursive: true });

      const proc = psSpawn("node", ["peer/src/server.js"], {
        TRACKER_URL: trackerUrl,
        PEER_PORT: String(peerPort),
        CONTROL_PORT: String(controlPort),
        PEER_HOST: BENCH_PEER_HOST,
        PEER_DATA_DIR: dataDir
      });
      processes.push(proc);
      peers.push({ peerPort, controlPort, dataDir, proc });

      proc.stdout.on("data", (d) => process.stdout.write(`[peer-${i + 1}] ${d}`));
      proc.stderr.on("data", (d) => process.stderr.write(`[peer-${i + 1}:err] ${d}`));
    }

    await Promise.all(
      peers.map((p, i) => waitForHealth(`http://localhost:${p.controlPort}/health`, `peer-${i + 1}`))
    );

    const sourceFile = path.join(os.tmpdir(), `campus-p2p-bench-input-${Date.now()}.bin`);
    fs.writeFileSync(sourceFile, Buffer.alloc(5 * 1024 * 1024, 65));
    const fileSizeBytes = fs.statSync(sourceFile).size;

    const seedPeer = peers[0];
    const reg = await httpJson(`http://localhost:${seedPeer.controlPort}/local/files/add`, "POST", {
      filePath: sourceFile
    });

    const fileId = reg.fileId;
    console.log(`Benchmark fileId: ${fileId}`);

    for (let i = 1; i < peers.length; i += 1) {
      await httpJson(`http://localhost:${peers[i].controlPort}/local/downloads/start`, "POST", { fileId });
    }
    const transferStartedAt = Date.now();

    const nonSeedPeers = peers.slice(1);
    const initialStats = {};
    for (const p of peers) {
      initialStats[p.controlPort] = await httpJson(`http://localhost:${p.controlPort}/local/stats`);
    }
    const completionByPort = {};

    let allDone = false;
    while (!allDone) {
      if (Date.now() - scenarioStartedAt > TIMEOUT_MS) {
        throw new Error("Benchmark timed out before all peers completed");
      }

      const statuses = await Promise.all(
        nonSeedPeers.map((p) =>
          httpJson(`http://localhost:${p.controlPort}/local/downloads/${fileId}/status`).catch(() => null)
        )
      );

      const elapsedTransferSec = Number(((Date.now() - transferStartedAt) / 1000).toFixed(2));
      statuses.forEach((status, index) => {
        const peer = nonSeedPeers[index];
        if (!status || !status.isComplete) return;
        if (completionByPort[peer.controlPort] !== undefined) return;
        completionByPort[peer.controlPort] = elapsedTransferSec;
      });

      const progress = statuses
        .map((s, i) => `peer-${i + 2}:${s ? `${s.progressPercent}%` : "n/a"}`)
        .join(" | ");
      console.log(`Progress => ${progress}`);

      allDone = statuses.every((s) => s && s.isComplete);
      if (!allDone) await sleep(POLL_MS);
    }

    const durationSec = (Date.now() - scenarioStartedAt) / 1000;
    const transferDurationSec = (Date.now() - transferStartedAt) / 1000;
    const finalStats = {};
    for (const p of peers) {
      finalStats[p.controlPort] = await httpJson(`http://localhost:${p.controlPort}/local/stats`);
    }

    const deltas = peers.map((p, idx) => {
      const uploadedDeltaBytes =
        finalStats[p.controlPort].uploadedBytes - initialStats[p.controlPort].uploadedBytes;
      const downloadedDeltaBytes =
        finalStats[p.controlPort].downloadedBytes - initialStats[p.controlPort].downloadedBytes;
      const isSeeder = idx === 0;
      return {
        peer: idx + 1,
        controlPort: p.controlPort,
        isSeeder,
        completionSec: isSeeder
          ? 0
          : completionByPort[p.controlPort] ?? Number(transferDurationSec.toFixed(2)),
        uploadedDelta: uploadedDeltaBytes,
        downloadedDelta: downloadedDeltaBytes,
        uploadedDeltaBytes,
        downloadedDeltaBytes,
        uploadedDeltaMB: toMB(uploadedDeltaBytes),
        downloadedDeltaMB: toMB(downloadedDeltaBytes),
        contributionScore: finalStats[p.controlPort].contributionScore
      };
    });

    const totalUploadedBytes = deltas.reduce((sum, d) => sum + d.uploadedDeltaBytes, 0);
    const totalDownloadedBytes = deltas.reduce((sum, d) => sum + d.downloadedDeltaBytes, 0);

    const report = {
      fileId,
      peerCount: PEER_COUNT,
      durationSec: Number(durationSec.toFixed(2)),
      transferDurationSec: Number(transferDurationSec.toFixed(2)),
      fileSizeBytes,
      fileSizeMB: toMB(fileSizeBytes),
      totalUploadedBytes,
      totalUploadedMB: toMB(totalUploadedBytes),
      totalDownloadedBytes,
      totalDownloadedMB: toMB(totalDownloadedBytes),
      deltas
    };

    const outPath = path.join(process.cwd(), "benchmark-report.json");
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

    console.table(
      deltas.map((d) => ({
        peer: `peer-${d.peer}`,
        role: d.isSeeder ? "seeder" : "leecher",
        completionSec: d.completionSec,
        uploadedMB: d.uploadedDeltaMB,
        downloadedMB: d.downloadedDeltaMB
      }))
    );

    console.log(
      `Benchmark complete in ${report.durationSec}s (transfer=${report.transferDurationSec}s, file=${report.fileSizeMB}MB)`
    );
    console.log(`Report written to ${outPath}`);
  } finally {
    for (const p of processes.reverse()) killTree(p);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
