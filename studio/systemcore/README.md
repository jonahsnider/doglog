# Studio on Systemcore

## Simulate a robot

Set `VITE_CONVEX_URL` to your development deployment. From the repository root, run `pnpm --dir studio systemcore:sim` with Node 26, pnpm and uv available. Open [Studio](http://127.0.0.1:5819/) in a browser. Use a separate browser profile to try simultaneous edits. Exit with Ctrl+C.

The simulator runs both Studio services and two local WPILib NetworkTables servers. Use the same Cloud deployment in Studio and connect test storage. Link the robot at `127.0.0.1` to start Relay. Choose **Upload logs automatically** in the linked robot's menu to test uploads. Check **Settings → Cloud** on Systemcore. Leave ports 5810, 6810, 7810 and 5819 free. The two sample volumes, generated WPILOG files, identity and shared dashboards live under `studio/build/simulation` and survive restarts. The default simulation only listens on loopback.

- Create an empty file named `enabled` in that directory to pause transfers. Remove it and wait ten seconds to resume.
- Create `stopped` to simulate robot code crashing. Diagnostics and shared editing should continue. Remove it to restart robot code.
- To rerun without rebuilding, use `uv run systemcore/simulate.py` from `studio` after a native build.

This exercises the app and real NT4 traffic. It does not emulate the Systemcore OS, USB mounts, processor, package manager or field network.

## Build the package

Set `VITE_CONVEX_URL` to the Cloud deployment URL and run `pnpm --dir studio systemcore:package` on Linux ARM64. To cross-build, set `SYSTEMCORE_NODE` to an absolute path to the same version of Node for Linux ARM64. The build embeds the service in that executable. Run the simulation build again before starting a native simulation on a different host architecture.

The output is `studio/build/doglog-studio-<version>.ipk`. Install or update through the Systemcore package manager and launch DogLog Studio on port 5819. Teammates on the robot network can edit shared dashboards and manage logs without signing in. Uninstall removes the service database. It leaves robot logs and browser data in place.

Before releasing, verify package lifecycle, both storage volumes, telemetry during restarts and resource usage on the target OS as described in the [spec](../openspec/specs/systemcore/spec.md).
