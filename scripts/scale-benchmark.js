const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const DEFAULT_COUNTS = [2, 3, 4, 5];
const COUNTS = (process.env.BENCH_COUNTS || "")
  .split(",")
  .map((v) => Number(v.trim()))
  .filter((v) => Number.isInteger(v) && v >= 2);

const PEER_COUNTS = COUNTS.length > 0 ? COUNTS : DEFAULT_COUNTS;
const BASE_TRACKER_PORT = Number(process.env.SCALE_BASE_TRACKER_PORT || 4200);
const BASE_PEER_PORT = Number(process.env.SCALE_BASE_PEER_PORT || 7200);
const BASE_CONTROL_PORT = Number(process.env.SCALE_BASE_CONTROL_PORT || 5200);

function runBench(peerCount, idx) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      BENCH_PEER_COUNT: String(peerCount),
      BENCH_TRACKER_PORT: String(BASE_TRACKER_PORT + idx * 20),
      BENCH_BASE_PEER_PORT: String(BASE_PEER_PORT + idx * 20),
      BENCH_BASE_CONTROL_PORT: String(BASE_CONTROL_PORT + idx * 20),
      BENCH_PEER_HOST: process.env.BENCH_PEER_HOST || "127.0.0.1"
    };

    const child = spawn("node", ["scripts/benchmark.js"], {
      cwd: process.cwd(),
      env,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      const text = d.toString();
      stdout += text;
      process.stdout.write(`[bench-${peerCount}] ${text}`);
    });
    child.stderr.on("data", (d) => {
      const text = d.toString();
      stderr += text;
      process.stderr.write(`[bench-${peerCount}:err] ${text}`);
    });

    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`benchmark failed for peerCount=${peerCount}\n${stderr || stdout}`));
      }
      const reportPath = path.join(process.cwd(), "benchmark-report.json");
      const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
      return resolve(report);
    });
  });
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function buildMarkdown(results) {
  const lines = [];
  lines.push("# Scaling Benchmark Report");
  lines.push("");
  lines.push("| Peer Count | Duration (s) | Avg Upload Delta (bytes) | Avg Download Delta (bytes) |");
  lines.push("|---:|---:|---:|---:|");
  for (const row of results) {
    lines.push(
      `| ${row.peerCount} | ${row.durationSec.toFixed(2)} | ${Math.round(row.avgUploaded)} | ${Math.round(row.avgDownloaded)} |`
    );
  }
  lines.push("");
  lines.push("Interpretation: lower duration at higher peer count indicates positive P2P scaling.");
  lines.push("");
  return lines.join("\n");
}

(async () => {
  const results = [];
  for (let i = 0; i < PEER_COUNTS.length; i += 1) {
    const peerCount = PEER_COUNTS[i];
    const report = await runBench(peerCount, i);

    const avgUploaded = mean(report.deltas.map((d) => d.uploadedDelta));
    const avgDownloaded = mean(report.deltas.map((d) => d.downloadedDelta));
    results.push({
      peerCount,
      durationSec: report.durationSec,
      avgUploaded,
      avgDownloaded
    });
  }

  const jsonPath = path.join(process.cwd(), "scaling-report.json");
  fs.writeFileSync(jsonPath, JSON.stringify({ runs: results }, null, 2));

  const md = buildMarkdown(results);
  const mdPath = path.join(process.cwd(), "scaling-report.md");
  fs.writeFileSync(mdPath, md);

  console.log(`Scaling benchmark complete.`);
  console.log(`JSON: ${jsonPath}`);
  console.log(`Markdown: ${mdPath}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

