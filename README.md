# DogLog

![DogLog banner](./banner.png)

DogLog is a logging library for FRC teams, created for use on [Team 581](https://github.com/team581).

See [**the documentation site**](https://doglog.dev) for more information.

## DogLog Studio desktop releases

All three channels publish installers on [GitHub Releases](https://github.com/jonahsnider/doglog/releases).

- **Stable** releases come from Release Please. The download button in [Studio](https://doglog.studio) uses this channel once the first stable release is published.
- **Nightly** checks `main` daily at 08:23 UTC and publishes a build if the commit has changed since the last successful Nightly run.
- **Dev** builds the latest push to `main`, replacing any older Dev build in progress.

To switch channels in the desktop app, open **Settings → System → Release channel** and install the update Studio offers from that channel.

If you're still on a Preview build, download an installer from one of the new channels first. Preview builds still point to the old update feed.

## Installation

**Please see the [installation guide](https://doglog.dev/getting-started/installation/) for more information.**

### Installing via WPILib VS Code extension

DogLog is available to install through the WPILib VS Code extension.

### Vendordep URL

```text
https://doglog.dev/vendordep.json
```

## Usage

**Please see the [usage guide](https://doglog.dev/getting-started/usage/) for more information.**

First, import the library from the dev.doglog namespace:

```java
import dev.doglog.DogLog;
```

And then you can use Doglog.log() to log values like so:

```java
DogLog.log("Arm/Position", motor.getPosition().getValue());
```

You can include these log statements in your periodic methods, or anywhere else you want to log data.

## Project goals

- Get started in seconds
  - Add the vendordep and start logging, no configuration or setup boilerplate needed
- Performance where it counts
  - DogLog was designed for fast logging, powered by WPILib's highly optimized `Telemetry` API
- Configurable to the core
  - Customize practically all logger behavior with a simple, yet powerful, configuration API
- Log with confidence
  - DogLog was created to address the lack of a safe and fault-tolerant logging solution for FRC, without sacrificing developer experience
