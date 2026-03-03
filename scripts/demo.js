const { spawn } = require("child_process");
const os = require("os");
const path = require("path");

function run(name, cmd, args, env = {}) {
  const p = spawn(cmd, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"]
  });
  p.stdout.on("data", (d) => process.stdout.write(`[${name}] ${d}`));
  p.stderr.on("data", (d) => process.stderr.write(`[${name}:err] ${d}`));
  return p;
}

const tracker = run("tracker", "npm", ["run", "dev:tracker"]);
const peer1 = run("peer1", "node", ["peer/src/server.js"], {
  PEER_PORT: "7001",
  CONTROL_PORT: "5001",
  TRACKER_URL: "http://localhost:4000",
  PEER_DATA_DIR: path.join(os.tmpdir(), "campus-p2p-demo-peer1")
});
const peer2 = run("peer2", "node", ["peer/src/server.js"], {
  PEER_PORT: "7002",
  CONTROL_PORT: "5002",
  TRACKER_URL: "http://localhost:4000",
  PEER_DATA_DIR: path.join(os.tmpdir(), "campus-p2p-demo-peer2")
});
const client = run("client", "npm", ["run", "dev:client"]);

console.log("Demo stack started: tracker(4000), peer1(5001/7001), peer2(5002/7002), client(5173)");
console.log("Press Ctrl+C to stop all processes.");

function stopAll() {
  for (const p of [client, peer2, peer1, tracker]) {
    try { p.kill("SIGTERM"); } catch {}
  }
}

process.on("SIGINT", () => {
  stopAll();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stopAll();
  process.exit(0);
});