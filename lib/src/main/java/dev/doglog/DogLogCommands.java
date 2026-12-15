package dev.doglog;

import java.util.ArrayList;
import java.util.IdentityHashMap;
import org.wpilib.command3.Command;
import org.wpilib.command3.Scheduler;
import org.wpilib.command3.SchedulerEvent;
import org.wpilib.system.RobotController;
import org.wpilib.telemetry.Telemetry;

/** Optional lifecycle logging for teams using the Commands v3 vendordep. */
public final class DogLogCommands {
  /**
   * Tracks command starts, completions, cancellations, interruptions, and errors. Only the first
   * registration for a key takes effect.
   *
   * <p>Register before scheduling commands. Call {@code DogLog.log(key, scheduler)} on the
   * scheduler thread after each run. DogLog writes pending events to {@code key + "/Events"} before
   * the snapshot.
   *
   * @param key The log key for this scheduler.
   * @param scheduler The scheduler to observe.
   */
  public static void track(String key, Scheduler scheduler) {
    var logger = new DogLogCommands(scheduler);
    var previous =
        DogLog.SCHEDULER_LOGS.putIfAbsent(
            key,
            value -> {
              if (value == scheduler) {
                logger.flush(key);
              }
            });
    if (previous == null) {
      scheduler.addEventListener(logger::observe);
    }
  }

  private final Scheduler scheduler;
  private boolean initialized;
  private final IdentityHashMap<Command, Integer> active = new IdentityHashMap<>();

  private final ArrayList<String> fields = new ArrayList<>();

  private DogLogCommands(Scheduler scheduler) {
    this.scheduler = scheduler;
  }

  private void add(String kind, int id, long nanos) {
    // Bound memory use if the caller stops logging snapshots.
    if (fields.size() >= 4096) {
      fields.clear();
    }
    if (fields.isEmpty()) {
      fields.add("DogLog/Commands/1");
      fields.add("");
    }
    fields.add(kind);
    fields.add(Integer.toString(id));
    fields.add(Long.toString(nanos / 1000));
  }

  private boolean end(String outcome, Command command, long time) {
    var id = active.remove(command);
    if (id == null) {
      return false;
    }
    add(outcome, id, time);
    return true;
  }

  private void flush(String key) {
    if (!initialized) {
      // ProtobufLogEntry.update can retain a small buffer limit when a snapshot grows.
      Telemetry.keepDuplicates(key);
      initialized = true;
    }
    if (!fields.isEmpty()) {
      // Studio anchors robot-clock microseconds to this batch's log or NetworkTables timestamp.
      fields.set(1, Long.toString(RobotController.getTime() / 1000));
      DogLog.log(key + "/Events", fields.toArray(String[]::new));
      fields.clear();
    }
  }

  private void observe(SchedulerEvent event) {
    if (!DogLog.isEnabled()) {
      fields.clear();
      active.clear();
      return;
    }
    switch (event) {
      case SchedulerEvent.Mounted(var command, var time) -> {
        // Mounts repeat when a coroutine resumes. Cancellation removes the ID before notifying us.
        if (active.containsKey(command)) {
          return;
        }
        int id = scheduler.runId(command);
        active.put(command, id);
        var parent = scheduler.getParentOf(command);
        add("start", id, time);
        fields.add(command.name());
        fields.add(parent == null ? "0" : Integer.toString(scheduler.runId(parent)));
        var requirements = command.requirements();
        fields.add(Integer.toString(requirements.size()));
        for (var requirement : requirements) {
          fields.add(requirement.getName());
        }
      }
      case SchedulerEvent.Interrupted(var command, var by, var time) -> {
        // Consume the ID before the following cancellation can overwrite the outcome.
        if (end("interrupted", command, time)) {
          fields.add(by.name());
          fields.add(Integer.toString(scheduler.runId(by)));
        }
      }
      case SchedulerEvent.Completed(var command, var time) -> end("completed", command, time);
      case SchedulerEvent.CompletedWithError(var command, var error, var time) ->
          end("error", command, time);
      case SchedulerEvent.Canceled(var command, var time) -> end("canceled", command, time);
      default -> {}
    }
  }
}
