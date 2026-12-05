# DogLog benchmarks

## Run the suite

Run from the repo root with Node 26 and the repo's pinned pnpm. For the full suite, use a logged-in macOS desktop session.

- **Desktop:** Install the Xcode command-line tools and put both apps in `/Applications`. Clear first-launch prompts, disconnect live sources, select the same lightweight layout in both apps (such as an empty line graph), and quit them before running.
- **Chrome:** Install Chrome. For runs that include AdvantageScope Lite, also install `uv` and authenticate `gh` unless using `--lite-dir`. Leave ports 4173 (Studio) and 5808 (Lite) free for the apps being tested. The loopback URL below satisfies the build without a running Convex backend or Studio account.

```sh
pnpm install --frozen-lockfile
export VITE_CONVEX_URL=http://127.0.0.1:3210
pnpm --filter @doglog/benchmarks suite --fixtures /path/to/fixtures.json
```

Chrome runs headless, so the checks don't open windows or take focus. Headless Chrome can use either a GPU or a software WebGL renderer. Its frame pacing can differ from a visible window's, and the Play click can land at a different point in Studio's work after opening a log. Pass `--headed` to show Chrome instead, and only compare results from the same mode; the report labels headless runs.

The Chrome checks also run on Linux. Without Chrome installed, set `CHROME_PATH` to a Chrome for Testing binary. Use the same machine and Chrome mode for comparable runs.

Each run writes `benchmark-report.md` and raw JSONL under a new `benchmarks/results/` folder. The default is 10 samples per app and workload, and one size measurement per installed bundle. The macOS size check also reports the allocated disk space in `~/Library/Application Support/AdvantageScope` separately, if the directory exists. Use `--runs 1` to check your setup. Omit `--fixtures` and `--synthetic` to run startup, size, and the Chrome stock 3D field check without opening logs.

## Fixtures

Pass `--synthetic` instead of `--fixtures` to use generated match-shaped WPILOGs of about 50, 100, and 150 MB, graphing `/Robot/SystemStats/BatteryVoltage`. They're written to `benchmarks/fixtures/` on each run, and the output is the same every time. For the desktop checks, run `pnpm --filter @doglog/benchmarks fixtures` first, then prepare both apps with those files as described below.

For real logs, save a JSON array with paths relative to that file or absolute paths. Use real logs around 50, 100, and 150 MB. Each `signal` must be a numeric entry in that log. `scopeSignal` names the same HOOT channel in AdvantageScope when its entry path differs.

```json
[
	{ "path": "match-50mb.wpilog", "signal": "/Robot/SystemStats/BatteryVoltage" },
	{ "path": "match-100mb.wpilog", "signal": "/Robot/SystemStats/BatteryVoltage" },
	{ "path": "practice-150mb.wpilog", "signal": "/Robot/SystemStats/BatteryVoltage" },
	{
		"path": "match.hoot",
		"signal": "/Phoenix6/rio/TalonFX-17/MotorVoltage",
		"scopeSignal": "Phoenix6/TalonFX-17/MotorVoltage"
	}
]
```

For desktop log checks, use macOS 14.2 or newer in English and grant the terminal Screen Recording and Accessibility permissions. In each app, save one line graph in one window (at least 640 × 400 points). Use a colored line, keep legends visible, hide entry browsers, and use the full log time range. Open each fixture once in both apps and confirm **only the intended trace draws**. The apps may decode different HOOT channels; clear any decoder or license prompts yourself. Close the logs before quitting, and leave the desktop alone during the run.

Chrome configures its own graphs and streams WPILOGs over loopback HTTP. HOOT runs on desktop only.

The Chrome checks also time switching between Studio pages with the first WPILOG open: Logs, Settings, a one-graph dashboard, and two twelve-pane dashboards. AdvantageScope Lite has no equivalent pages, so this check runs Studio only.

## Run a subset

```sh
pnpm --filter @doglog/benchmarks suite --only macos --runs 3 --fixtures /path/to/fixtures.json
pnpm --filter @doglog/benchmarks suite --only chrome --fixtures /path/to/fixtures.json
pnpm --filter @doglog/benchmarks suite --only wpilog-local --fixtures /path/to/fixtures.json
pnpm --filter @doglog/benchmarks suite --only field
pnpm --filter @doglog/benchmarks suite --only navigation --synthetic
pnpm --filter @doglog/benchmarks suite --only widgets --runs 3
pnpm --filter @doglog/benchmarks suite --only size
pnpm --filter @doglog/benchmarks suite --help
```

For one WPILOG, pass `--wpilog /path/to/match.wpilog --signal '/Robot/SystemStats/BatteryVoltage'` instead of a fixture list. Add `--local-file` to include that file in both the macOS and Chrome checks on a full run.

For Windows size, pass both `--studio-exe /path/to/DogLog-Studio-windows-setup.exe` and `--advantagescope-exe /path/to/advantagescope-win-x64-<version>.exe` with `--only size`, using the same architecture for both. Outside Windows this measures only the installers. On Windows, install both apps first; the check also measures each install folder, checks that each installer matches the installed version, and reports `%APPDATA%\AdvantageScope` separately.

For macOS installer size, add both `--studio-dmg /path/to/Studio.dmg` and `--advantagescope-dmg /path/to/AdvantageScope.dmg` matching the installed builds and architectures. For another Lite build, pass `--lite-run <GitHub Actions run ID>` and `--lite-version <version>` together (default: v27.0.0-beta-1). To rerun after an artifact expires, keep the unpacked `advantagescopelite-desktop` artifact and pass `--lite-dir <path>` and `--lite-version <version>` instead.

```sh
pnpm --filter @doglog/benchmarks report /path/to/results/*.jsonl
```

## Widget stress

`suite --only widgets` builds Studio for Chrome and generates its own deterministic WPILOGs. It doesn't need `--synthetic`, a downloaded comparison app, or GitHub credentials. Each timed visit opens a single-widget dashboard with the log already loaded in a fresh browser context. The report compares these workloads side by side:

| Widget     | What grows from baseline to stress                                                                                                                    | Interaction after opening                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Graph      | 2,000 → 250,000 samples per numeric series; separately, 4 → 30 series; separately, 8 → 50,000 distinct values across the same 50,000 discrete samples | Wheel zoom on the time axis range                         |
| Table      | 8,000 → 400,000 distinct row timestamps; separately, 4 → 30 columns with 2,000 staggered samples each                                                 | Playback following the cursor                             |
| Histogram  | 8,000 → 1 million unsorted values across four series                                                                                                  | Wheel zoom on the time axis range, recomputing statistics |
| Console    | 5,000 → 250,000 messages across two entries                                                                                                           | Text filter matching 10% of messages                      |
| Field (2D) | 32 → 4,096 each of markers and path points per update                                                                                                 | Playback                                                  |
| Field (3D) | 32 → 256 markers and 32 → 4,096 path points per update                                                                                                | Playback                                                  |
| Robot (2D) | 8 → 256 animated mechanism ligaments                                                                                                                  | Playback                                                  |
| Swerve     | 2 → 16 four-module traces and 3,000 → 20,000 samples per trace                                                                                        | Playback                                                  |
| Controller | 5,000 → 250,000 samples each of buttons and axes                                                                                                      | Playback                                                  |

Opening, zooming, and filtering use the browser's input timestamp and the next render opportunity after the expected output appears. Playback reports p95 and maximum gaps between main-thread animation callbacks over at least 1.5 seconds; these are not GPU frame times. Check the reported renderer and use GPU-backed Chrome to judge 3D performance on target hardware. `--runs 1` verifies setup; use repeated runs for comparisons, not fixed pass/fail thresholds. The raw JSONL keeps failed samples as well as successful ones.

Console rows are virtualized, but initial merge and filtering still touch every message. Camera and Video need resolution, frame rate, decode, or clip-count workloads rather than larger log histories. Notepad needs a document-size workload, and Tuning is a separate live-only page. This benchmark doesn't cover those workloads, live ingestion, or raw CAD performance in the Robot widget.
