package dev.doglog;

import static dev.doglog.Formula.abs;
import static dev.doglog.Formula.avgOverTime;
import static dev.doglog.Formula.count;
import static dev.doglog.Formula.derivative;
import static dev.doglog.Formula.entry;
import static dev.doglog.Formula.ifElse;
import static dev.doglog.Formula.integral;
import static dev.doglog.Formula.maxOverTime;
import static dev.doglog.Formula.min;
import static dev.doglog.Formula.minOverTime;
import static dev.doglog.Formula.of;
import static dev.doglog.Formula.time;
import static dev.doglog.Formula.totalTime;
import static dev.doglog.Formula.unwrap;
import static dev.doglog.Formula.wrap;
import static org.assertj.core.api.Assertions.assertThat;
import static org.wpilib.units.Units.Celsius;
import static org.wpilib.units.Units.Degrees;
import static org.wpilib.units.Units.Feet;
import static org.wpilib.units.Units.Gs;
import static org.wpilib.units.Units.Inches;
import static org.wpilib.units.Units.Meters;
import static org.wpilib.units.Units.MetersPerSecondPerSecond;
import static org.wpilib.units.Units.Milliseconds;
import static org.wpilib.units.Units.Minutes;
import static org.wpilib.units.Units.NewtonMeters;
import static org.wpilib.units.Units.Percent;
import static org.wpilib.units.Units.RotationsPerMinute;

import java.nio.file.Path;
import java.util.Map;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class FormulaTest {
  private enum ShooterState {
    SCORE
  }

  /**
   * A formula, condition, or struct formula for each case in the shared fixtures without errors, by
   * its name.
   */
  private static final Map<String, Object> BUILDERS =
      Map.ofEntries(
          Map.entry("round-before-output-conversion", Formula.round(entry("Drive/X"))),
          Map.entry("ceil-feet", Formula.ceil(entry("Drive/X", Feet))),
          Map.entry("floor-degrees", Formula.floor(entry("Gyro/Yaw", Degrees))),
          Map.entry("round-temperature", Formula.round(entry("Motor/Temp", Celsius), 2)),
          Map.entry(
              "tracking-error-in-inches",
              abs(entry("Arm/Position").minus(entry("Arm/Target"))).minus(Inches.of(2))),
          Map.entry(
              "inputs-hold-their-latest-value",
              entry("Shooter/Target").minus(entry("Shooter/Measured"))),
          Map.entry("derivative", derivative(entry("Drive/Velocity"))),
          Map.entry("integral", integral(entry("Drive/Speed"))),
          Map.entry("integral-starts-over-after-a-gap", integral(entry("Drive/Speed"))),
          Map.entry("integral-pauses-outside-ranges", integral(entry("Drive/Speed"))),
          Map.entry("avg-over-time-weights-by-time", avgOverTime(entry("Drive/Speed"))),
          Map.entry("avg-over-time-skips-gaps", avgOverTime(entry("Drive/Speed"))),
          Map.entry(
              "avg-over-time-window", avgOverTime(entry("Drive/Speed"), Milliseconds.of(150))),
          Map.entry("avg-over-time-temperature", avgOverTime(entry("Motor/Temp", Celsius))),
          Map.entry("avg-over-time-of-a-boolean", avgOverTime(Condition.entry("DS/enabled"))),
          Map.entry(
              "avg-over-time-holds-values-logged-rarely",
              avgOverTime(Condition.entry("DS/autonomous"))),
          Map.entry(
              "max-over-time-includes-the-current-value", maxOverTime(entry("Motor/Current"))),
          Map.entry(
              "min-over-time-window", minOverTime(entry("Battery/Voltage"), Milliseconds.of(150))),
          Map.entry("count", count(Condition.entry("Intake/HasPiece"))),
          Map.entry(
              "time-of-each-time",
              time(Condition.entryEquals("Shooter/State", ShooterState.SCORE))),
          Map.entry("total-time", totalTime(Condition.entryEquals("Shooter/State", "SCORE"))),
          Map.entry("time-holds-rare-values-and-skips-gaps", time(Condition.entry("DS/enabled"))),
          Map.entry("string-escapes", Condition.entryEquals("Driver/Note", "say \"hi\" \\o/")),
          Map.entry("division-by-zero", entry("A").div(entry("B"))),
          Map.entry("unwrap", unwrap(entry("Gyro/Yaw", Degrees))),
          Map.entry("wrap", wrap(entry("Turret/Angle", Degrees))),
          Map.entry(
              "min-converts-to-the-first-unit", min(entry("A", Meters), of(Inches.of(2)), of(1))),
          Map.entry("bare-numbers-scale", entry("A", Feet).times(2)),
          Map.entry(
              "temperature-difference",
              entry("Motor/Temp", Celsius).minus(entry("Ambient", Celsius))),
          Map.entry("comparison-converts-units", entry("Arm/Error", Meters).lessThan(Inches.of(2))),
          Map.entry(
              "bare-numbers-compare-in-the-other-unit",
              entry("Arm/Error", Inches).greaterThanOrEqualTo(2)),
          Map.entry(
              "logical-operators",
              Condition.entry("Intake/HasPiece").and(Condition.entry("Shooter/Ready").not())),
          Map.entry(
              "not-wraps-comparisons",
              entry("Arm/Error").greaterThan(2).not().or(Condition.entry("Override"))),
          Map.entry(
              "booleans-compare-with-each-other",
              Condition.entry("A").isNotEqualTo(Condition.entry("B"))),
          Map.entry("near", entry("Arm/Position").isNear(entry("Arm/Target"), Inches.of(1))),
          Map.entry(
              "near-with-a-negative-tolerance-is-missing",
              entry("A").isNear(of(0), entry("Tolerance"))),
          Map.entry(
              "struct-array-elements",
              entry("Drive/Modules/0/velocity").minus(entry("Drive/Modules/1/velocity"))),
          Map.entry(
              "missing-inputs-make-logic-missing",
              entry("A").greaterThan(0).or(Condition.entry("B"))),
          Map.entry(
              "conditional-converts-both-results",
              ifElse(
                  Condition.entry("Intake/HasPiece"),
                  entry("Arm/Position", Inches),
                  entry("Arm/Stow", Meters))),
          Map.entry(
              "conditional-only-uses-the-chosen-result",
              ifElse(
                  entry("Drive/Speed").greaterThan(0.1),
                  entry("Drive/Current").div(entry("Drive/Speed")),
                  of(0))),
          Map.entry(
              "nested-conditionals-group-from-the-right",
              ifElse(
                      entry("Arm/A").greaterThan(0),
                      entry("Arm/A"),
                      ifElse(entry("Arm/B").greaterThan(0), entry("Arm/B"), of(0)))
                  .times(2)),
          Map.entry(
              "starts-with-matches-case", Condition.entryStartsWith("Shooter/State", "SCORE")),
          Map.entry(
              "contains-and-ends-with",
              Condition.entryContains("Shooter/State", "HIGH")
                  .or(Condition.entryEndsWith("Shooter/State", "_LOW"))),
          Map.entry(
              "remainder-keeps-the-dividends-sign",
              entry("Turret/Angle", Degrees).mod(Degrees.of(360))),
          Map.entry("remainder-by-zero", entry("A").mod(entry("B"))),
          Map.entry(
              "in-matches-any-value",
              Condition.entryIn("Shooter/State", "SCORE_HIGH", "SCORE_LOW")),
          Map.entry("not-wraps-in", entry("Robot/Mode").isIn(of(1), of(3)).not()),
          Map.entry(
              "in-converts-units",
              entry("Auto/Delay", Milliseconds).isIn(of(500), of(Minutes.of(1.5)))),
          Map.entry(
              "pose2d-in-meters-and-radians",
              StructFormula.pose2d(
                  entry("Drive/X", Feet), entry("Drive/Y"), entry("Gyro/Yaw", Degrees))),
          Map.entry(
              "pose3d-rotates-by-roll-then-pitch-then-yaw",
              StructFormula.pose3d(
                  entry("Drive/X"),
                  entry("Drive/Y"),
                  of(0.5),
                  entry("Gyro/Roll", Degrees),
                  of(0),
                  entry("Gyro/Yaw", Degrees))));

  static Stream<Arguments> fixtures() {
    var cases =
        JsonMapper.shared()
            .readTree(Path.of(System.getProperty("formulaFixtures"), "evaluation.json").toFile());
    return StreamSupport.stream(cases.spliterator(), false)
        .filter(fixture -> !fixture.has("errors"))
        .map(fixture -> Arguments.of(fixture.get("name").asString(), fixture));
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("fixtures")
  void buildersWriteTheFixturesFormulas(String name, JsonNode fixture) {
    assertThat(BUILDERS).containsKey(name);
    assertThat(BUILDERS.get(name)).hasToString(fixture.get("formula").asString());
  }

  @Test
  void conditionsFollowPrecedence() {
    var a = Condition.entry("A");
    var b = Condition.entry("B");
    var c = Condition.entry("C");
    assertThat(a.or(b).and(c)).hasToString("(`/A` || `/B`) && `/C`");
    assertThat(a.and(b).or(c)).hasToString("`/A` && `/B` || `/C`");
    assertThat(a.and(b.and(c))).hasToString("`/A` && (`/B` && `/C`)");
    assertThat(a.not().not()).hasToString("!!`/A`");
    assertThat(a.and(b).not()).hasToString("!(`/A` && `/B`)");
    // Comparisons don't chain, so booleans compared with each other keep their parentheses
    assertThat(entry("X").lessThan(1).isEqualTo(b)).hasToString("(`/X` < 1) == `/B`");
    assertThat(entry("X").plus(1).lessThan(entry("Y").times(2))).hasToString("`/X` + 1 < `/Y` * 2");
  }

  @Test
  void entryPathsUseDotsOrBackticks() {
    assertThat(entry("/Odd`Name\\")).hasToString("`/Odd\\`Name\\\\`");
    // A path needs a dot, and every segment needs to fit
    assertThat(entry("Velocity")).hasToString("`/Velocity`");
    assertThat(entry("Shooter/Top RPM")).hasToString("`/Shooter/Top RPM`");
    assertThat(entry("0/Speed")).hasToString("`/0/Speed`");
  }

  @Test
  void numbersAreWrittenLikeJavaScript() {
    assertThat(Formula.formatNumber(2)).isEqualTo("2");
    assertThat(Formula.formatNumber(0.1)).isEqualTo("0.1");
    assertThat(Formula.formatNumber(-0.0)).isEqualTo("0");
    assertThat(Formula.formatNumber(1e20)).isEqualTo("100000000000000000000");
    assertThat(Formula.formatNumber(1e21)).isEqualTo("1e+21");
    assertThat(Formula.formatNumber(0.000001)).isEqualTo("0.000001");
    assertThat(Formula.formatNumber(1.5e-7)).isEqualTo("1.5e-7");
    assertThat(Formula.formatNumber(123456.789)).isEqualTo("123456.789");
  }

  @Test
  void parenthesesFollowPrecedence() {
    assertThat(entry("A").minus(entry("B").plus(entry("C")))).hasToString("`/A` - (`/B` + `/C`)");
    assertThat(entry("A").minus(entry("B")).plus(entry("C"))).hasToString("`/A` - `/B` + `/C`");
    assertThat(entry("A").plus(entry("B")).times(2)).hasToString("(`/A` + `/B`) * 2");
    assertThat(entry("A").div(entry("B").times(entry("C")))).hasToString("`/A` / (`/B` * `/C`)");
    // `^` groups from the right and binds tighter than `-`
    assertThat(entry("A").pow(entry("B")).pow(2)).hasToString("(`/A` ^ `/B`) ^ 2");
    assertThat(entry("A").pow(entry("B").pow(2))).hasToString("`/A` ^ `/B` ^ 2");
    assertThat(of(-2).pow(2)).hasToString("(-2) ^ 2");
    assertThat(entry("A").pow(-1)).hasToString("`/A` ^ -1");
    assertThat(entry("A").negate().negate()).hasToString("--`/A`");
    assertThat(entry("A").minus(-2)).hasToString("`/A` - -2");
  }

  @Test
  void unitsAreWrittenInTheLanguage() {
    assertThat(Formula.unitText(MetersPerSecondPerSecond)).isEqualTo("m/s^2");
    assertThat(Formula.unitText(NewtonMeters)).isEqualTo("m*N");
    assertThat(Formula.unitText(RotationsPerMinute)).isEqualTo("rot/min");
    // Units the language doesn't have are converted to their base unit
    assertThat(of(Gs.of(1))).hasToString("9.80665[m/s^2]");
    assertThat(of(Percent.of(50))).hasToString("0.5");
  }
}
