// Runs `tblaunch run <project> --tests ...` and runs again, up to twice, the cases that failed
// with the compiler's "main thread is busy", which tbLauncher's notes count a load failure.
// Any other failure is not run again. Exit: 0 when every case passed, at once or on a retry;
// else the exit code of the tblaunch run that failed.
//
//   node tools/run-tests.mjs <tblaunch.exe> run <project> --tests [options...]

import { spawnSync } from "node:child_process";

const RETRIES = 2;
const BUSY = "main thread is busy";

const [exe, ...args] = process.argv.slice(2);
if (!exe || !args.includes("--tests")) {
  console.error("usage: node tools/run-tests.mjs <tblaunch.exe> run <project> --tests [options...]");
  process.exit(2);
}

function run(extra) {
  const r = spawnSync(exe, [...args, ...extra], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error) {
    console.error(`run-tests: ${exe} could not be started: ${r.error.message}`);
    process.exit(2);
  }
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  const lines = (r.stdout ?? "").split(/\r?\n/);
  const failed = lines.filter((l) => l.startsWith("FAIL "));
  const busy = failed
    .filter((l) => l.includes(BUSY))
    .map((l) => l.slice(5, l.indexOf(":", 5)))
    .filter((name) => name.length > 0);
  return { code: r.status ?? 2, failed: failed.length, busy };
}

// Cases that failed for any other reason are failures: they are reported and not run again.
let result = run([]);
let hard = result.failed - result.busy.length;
let code = hard > 0 ? result.code : 0;
for (let i = 1; i <= RETRIES && result.busy.length > 0; i++) {
  console.log(`run-tests: retry ${i} of ${RETRIES}, for "${BUSY}": ${result.busy.join(", ")}`);
  result = run(["--only", result.busy.join(",")]);
  hard += result.failed - result.busy.length;
  if (result.failed - result.busy.length > 0) code = result.code;
}
if (result.busy.length > 0) {
  console.log(`run-tests: still "${BUSY}" after ${RETRIES} retries: ${result.busy.join(", ")}`);
  code = result.code;
}
if (hard > 0) console.log(`run-tests: ${hard} case(s) failed for another reason, and were not run again`);
process.exit(code);
