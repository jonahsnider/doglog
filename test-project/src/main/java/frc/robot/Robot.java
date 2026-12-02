// Copyright (c) FIRST and other WPILib contributors.
// Open Source Software; you can modify and/or share it under the terms of
// the WPILib BSD license file in the root directory of this project.

package frc.robot;

import static org.wpilib.units.Units.Centimeters;
import static org.wpilib.units.Units.Meters;

import com.ctre.phoenix6.CANBus;
import com.ctre.phoenix6.hardware.TalonFX;
import dev.doglog.DogLog;
import dev.doglog.Formula;
import org.wpilib.command2.Command;
import org.wpilib.command2.CommandScheduler;
import org.wpilib.framework.TimedRobot;
import org.wpilib.hardware.bus.CANPort;
import org.wpilib.math.kinematics.SwerveModuleVelocity;
import org.wpilib.smartdashboard.Mechanism2d;
import org.wpilib.sysid.SysIdRoutineLog;
import org.wpilib.tunable.TunableDouble;
import org.wpilib.util.Alert;
import org.wpilib.util.Alert.Level;

public class Robot extends TimedRobot {
  private final Alert simulationAlert =
      new Alert("Simulation", "Example", "Example simulator alert", Level.MEDIUM);
  private final Mechanism2d mechanism = new Mechanism2d(3, 3);
  private final TalonFX motor = new TalonFX(5, new CANBus(CANPort.CAN_S0));
  private final TunableDouble tunableSupplier =
      DogLog.tunable(
          "my tunable number",
          0.0,
          value -> {
            DogLog.timestamp("Tunable/OnChange/Timestamp");
            DogLog.log("Tunable/OnChange/Value", value);
          });

  private Command m_autonomousCommand;

  private RobotContainer m_robotContainer;

  public Robot() {
    m_robotContainer = new RobotContainer();
    simulationAlert.set(true);
  }

  @Override
  public void autonomousExit() {}

  @Override
  public void autonomousInit() {
    m_autonomousCommand = m_robotContainer.getAutonomousCommand();

    if (m_autonomousCommand != null) {
      CommandScheduler.getInstance().schedule(m_autonomousCommand);
    }

    DogLog.clearFault("ExampleFault");
  }

  @Override
  public void autonomousPeriodic() {}

  @Override
  public void disabledExit() {}

  @Override
  public void disabledInit() {
    DogLog.decreaseFault("ExampleFault");
  }

  @Override
  public void disabledPeriodic() {}

  @Override
  public void robotPeriodic() {
    DogLog.time("CommandSchedulerExecutionSec");
    CommandScheduler.getInstance().run();
    DogLog.timeEnd("CommandSchedulerExecutionSec");

    DogLog.log("Debug/SwerveState", new SwerveModuleVelocity());
    DogLog.log(
        "Debug/SwerveStates",
        new SwerveModuleVelocity[] {
          new SwerveModuleVelocity(),
          new SwerveModuleVelocity(),
          new SwerveModuleVelocity(),
          new SwerveModuleVelocity()
        });
    DogLog.log("Debug/Position", motor.getPosition().getValueAsDouble());
    DogLog.log("Debug/Json", "{\"test\": \"json\"}", "json");
    DogLog.log("Debug/Mechanism", mechanism);
    DogLog.timestamp("Debug/Timestamp");

    DogLog.log("Tunable/SupplierValue", tunableSupplier.getAsDouble());

    DogLog.log("Random/Random", Math.random());

    DogLog.log("Units/Height1", 123, "inches");
    DogLog.log("Units/Height2", 123, Meters);
    DogLog.log("Units/Height3", Centimeters.of(123));
    DogLog.log("Units/Height4", 123, "Meter");
    DogLog.log("Units/Height5", 123, "meter");
    DogLog.log("Units/Height7", motor.getPosition().getValueAsDouble());

    // An enum that can't be converted to a struct
    DogLog.log("BrokenEnumStruct", SysIdRoutineLog.State.DYNAMIC_FORWARD);

    // Formulas
    DogLog.log("Formulas/One", 1);
    DogLog.log("Formulas/Two", 2);
    DogLog.computed(
        "Formulas/ThreeComputed",
        Formula.entry("Formulas/One").plus(Formula.entry("Formulas/Two")));
  }

  @Override
  public void teleopExit() {}

  @Override
  public void teleopInit() {
    if (m_autonomousCommand != null) {
      m_autonomousCommand.cancel();
    }
    DogLog.logFault("ExampleFault");
  }

  @Override
  public void teleopPeriodic() {}

  @Override
  public void utilityExit() {}

  @Override
  public void utilityInit() {
    CommandScheduler.getInstance().cancelAll();
  }

  @Override
  public void utilityPeriodic() {}
}
