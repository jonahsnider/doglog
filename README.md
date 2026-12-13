# DogLog

![DogLog and DogLog Studio](./banner.png)

Log data from your robot with DogLog and review it in DogLog Studio. [Team 581](https://github.com/team581) builds both tools for FRC teams. You can use either one independently.

| Tool              | What it does                                                                                           | Get started                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| **DogLog**        | Record sensor readings, setpoints, and robot state from Java using WPILib Telemetry and NetworkTables. | [Install the library](https://doglog.dev/getting-started/installation) · [Javadoc](https://javadoc.doglog.dev) |
| **DogLog Studio** | Review match logs, graph live data, tune mechanisms, and share dashboards with your team.              | [Open Studio](https://doglog.studio) · [Desktop downloads](https://doglog.dev/#studio)                         |

## DogLog for robot code

In the WPILib VS Code extension, install DogLog from this vendor dependency URL.

```text
https://doglog.dev/vendordep.json
```

Import `dev.doglog.DogLog` and log values from a periodic method. For example, record the speed you asked for alongside the speed you measured.

```java
DogLog.log("Shooter/Target", targetRpm, "rpm");
DogLog.log("Shooter/Speed", measuredRpm, "rpm");
```

No logger setup is required. See the [usage guide](https://doglog.dev/getting-started/usage) for units and configuration, or [tunable values](https://doglog.dev/reference/tunable-values) to change settings without redeploying.

## DogLog Studio

Studio opens WPILOG files from any WPILib project. Graph `Shooter/Target` and `Shooter/Speed` together to see how long the shooter takes to reach its target speed.

- [Review a sample match](https://doglog.dev/studio/getting-started) without a robot or an account.
- [Connect live and tune a mechanism](https://doglog.dev/studio/live).
- [Share a dashboard](https://doglog.dev/studio/sharing) while each teammate reviews a different run.
- [Compare Studio with AdvantageScope, AdvantageScope Lite, and AdvantageTune](https://doglog.dev/studio/comparison).
