const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TRACKER_PORT = Number(process.env.BENCH_TRACKER_PORT || 4100);
const BASE_PEER_PORT = Number(process.env.BENCH_BASE_PEER_PORT || 7101);
const BASE_CONTROL_PORT = Number(process.env.BENCH_BASE_CONTROL_PORT || 5101);
const PEER_COUNT = Number(process.env.BENCH_PEER_COUNT || 3);
const POLL_MS = Number(process.env.BENCH_POLL_MS || 1500);
const TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MS || 120000);

function psSpawn(command, args, env = {}) {
  return spawn(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"]
  });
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
  const startedAt = Date.now();

  try {
    const tracker = psSpawn("node", ["tracker/src/server.js"], {
      TRACKER_PORT: String(TRACKER_PORT),
      TRACKER_STORE: "memory"
    });
    processes.push(tracker);

    tracker.stdout.on("data", (d) => process.stdout.write(`[tracker] ${d}`));
    tracker.stderr.on("data", (d) => process.stderr.write(`[tracker:err] ${d}`));

    await waitForHealth(`http://localhost:${TRACKER_PORT}/health`, "tracker");

    const trackerUrl = `http://localhost:${TRACKER_PORT}`;
    const peers = [];

    for (let i = 0; i < PEER_COUNT; i += 1) {
      const peerPort = BASE_PEER_PORT + i;
      const controlPort = BASE_CONTROL_PORT + i;
      const dataDir = path.join(os.tmpdir(), `campus-p2p-bench-peer-${i + 1}`);
      fs.mkdirSync(dataDir, { recursive: true });

      const proc = psSpawn("node", ["peer/src/server.js"], {
        TRACKER_URL: trackerUrl,
        PEER_PORT: String(peerPort),
        CONTROL_PORT: String(controlPort),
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

    const seedPeer = peers[0];
    const reg = await httpJson(`http://localhost:${seedPeer.controlPort}/local/files/add`, "POST", {
      filePath: sourceFile
    });

    const fileId = reg.fileId;
    console.log(`Benchmark fileId: ${fileId}`);

    for (let i = 1; i < peers.length; i += 1) {
      await httpJson(`http://localhost:${peers[i].controlPort}/local/downloads/start`, "POST", { fileId });
    }

    const nonSeedPeers = peers.slice(1);
    const initialStats = {};
    for (const p of peers) {
      initialStats[p.controlPort] = await httpJson(`http://localhost:${p.controlPort}/local/stats`);
    }

    let allDone = false;
    while (!allDone) {
      if (Date.now() - startedAt > TIMEOUT_MS) {
        throw new Error("Benchmark timed out before all peers completed");
      }

      const statuses = await Promise.all(
        nonSeedPeers.map((p) =>
          httpJson(`http://localhost:${p.controlPort}/local/downloads/${fileId}/status`).catch(() => null)
        )
      );

      const progress = statuses
        .map((s, i) => `peer-${i + 2}:${s ? `${s.progressPercent}%` : "n/a"}`)
        .join(" | ");
      console.log(`Progress => ${progress}`);

      allDone = statuses.every((s) => s && s.isComplete);
      if (!allDone) await sleep(POLL_MS);
    }

    const durationSec = (Date.now() - startedAt) / 1000;
    const finalStats = {};
    for (const p of peers) {
      finalStats[p.controlPort] = await httpJson(`http://localhost:${p.controlPort}/local/stats`);
    }

    const report = {
      fileId,
      peerCount: PEER_COUNT,
      durationSec: Number(durationSec.toFixed(2)),
      deltas: peers.map((p, idx) => ({
        peer: idx + 1,
        controlPort: p.controlPort,
        uploadedDelta:
          finalStats[p.controlPort].uploadedBytes - initialStats[p.controlPort].uploadedBytes,
        downloadedDelta:
          finalStats[p.controlPort].downloadedBytes - initialStats[p.controlPort].downloadedBytes,
        contributionScore: finalStats[p.controlPort].contributionScore
      }))
    };

    const outPath = path.join(process.cwd(), "benchmark-report.json");
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`Benchmark complete in ${report.durationSec}s`);
    console.log(`Report written to ${outPath}`);
  } finally {
    for (const p of processes.reverse()) killTree(p);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});