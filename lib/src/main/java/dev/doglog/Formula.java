package dev.doglog;

import com.google.errorprone.annotations.Immutable;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.StringJoiner;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.wpilib.units.Measure;
import org.wpilib.units.MultUnit;
import org.wpilib.units.PerUnit;
import org.wpilib.units.Unit;
import org.wpilib.units.measure.Time;

/**
 * A formula that DogLog Studio calculates a computed entry with, from the values of other entries.
 * Log one with {@link DogLog#computed(String, Formula)}.
 *
 * <p>Build formulas from entries and numbers with the static methods and the arithmetic methods,
 * ex. {@code abs(entry("Arm/Position").minus(entry("Arm/Target"))).minus(Inches.of(2))}. Studio
 * converts between units, so values with different units of the same measure can be combined.
 * Comparisons, like {@link #lessThan(Formula)}, make a {@link Condition}.
 *
 * <p>Fields of logged structs are entries too, ex. {@code entry("Drive/Pose/translation/x")}, and
 * Studio knows the units of WPILib's.
 *
 * <p>{@link #toString()} returns the formula's text in the {@code @team581/log-formula} language.
 */
@Immutable
public final class Formula {
  /**
   * The metadata property that marks a string entry as a formula, set to the formula language
   * version.
   */
  static final String PROPERTY = "doglog.formula";

  // How tightly each kind of expression binds, see `format()` in @team581/log-formula
  private static final int CONDITIONAL = 0;
  static final int OR = 1;
  static final int AND = 2;
  static final int NOT = 3;
  static final int COMPARISON = 4;
  private static final int SUM = 5;
  private static final int PRODUCT = 6;
  private static final int NEGATION = 7;
  private static final int POWER = 8;
  static final int ATOM = 9;

  /** Paths written with dots, ex. {@code /Arm/Position} as {@code Arm.Position}. */
  private static final Pattern DOTTED_PATH = Pattern.compile("/[A-Za-z_]\\w*(?:/\\w+)+");

  /** The name of WPILib's unit for numbers without a unit. */
  private static final String NO_UNIT = "<?>";

  /** The absolute value. */
  public static Formula abs(Formula value) {
    return call("abs", value);
  }

  /** The angle of the point ({@code x}, {@code y}) from the X axis, in radians. */
  public static Formula atan2(Formula y, Formula x) {
    return call("atan2", y, x);
  }

  /** The fraction of the time since the first value that the condition was true, from 0 to 1. */
  public static Formula avgOverTime(Condition value) {
    return avgOverTime(new Formula(value.toString(), ATOM));
  }

  /**
   * The fraction of the last {@code window} that the condition was true, from 0 to 1. It has no
   * value until a full window was logged.
   */
  public static Formula avgOverTime(Condition value, Time window) {
    return avgOverTime(new Formula(value.toString(), ATOM), window);
  }

  /** The average since the first value, weighted by how long each value was held. */
  public static Formula avgOverTime(Formula value) {
    return call("avg_over_time", value);
  }

  /**
   * The average over the last {@code window}, weighted by how long each value was held, ex. a
   * moving average. It has no value until a full window was logged.
   */
  public static Formula avgOverTime(Formula value, Time window) {
    return call("avg_over_time", value, of(window));
  }

  /** The value rounded up in its unit. */
  public static Formula ceil(Formula value) {
    return call("ceil", value);
  }

  /** The value limited to {@code low} through {@code high}. */
  public static Formula clamp(Formula value, Formula low, Formula high) {
    return call("clamp", value, low, high);
  }

  /** The cosine of an angle. */
  public static Formula cos(Formula angle) {
    return call("cos", angle);
  }

  /**
   * How many times the condition became true, ex. game pieces intaken. It counts 1 when the
   * condition is true at its first value.
   */
  public static Formula count(Condition condition) {
    return call("count", new Formula(condition.toString(), ATOM));
  }

  /** 0 when the value is within {@code width} of 0, otherwise the value. */
  public static Formula deadband(Formula value, Formula width) {
    return call("deadband", value, width);
  }

  /** The rate of change per second, ex. acceleration from velocity. */
  public static Formula derivative(Formula value) {
    return call("derivative", value);
  }

  /**
   * An entry's value.
   *
   * @param key The entry's key, ex. {@code "Drive/Velocity"}.
   */
  public static Formula entry(String key) {
    var path = key.startsWith("/") ? key : "/" + key;
    if (DOTTED_PATH.matcher(path).matches()) {
      return new Formula(path.substring(1).replace('/', '.'), ATOM);
    }
    return new Formula('`' + path.replace("\\", "\\\\").replace("`", "\\`") + '`', ATOM);
  }

  /**
   * An entry's value in a unit, for entries logged without unit metadata.
   *
   * @param key The entry's key, ex. {@code "Gyro/Yaw"}.
   * @param unit The unit the entry's values are in.
   */
  public static Formula entry(String key, Unit unit) {
    var unitText = unitText(unit);
    return new Formula(
        entry(key).text + '[' + (unitText == null ? unit.name() : unitText) + ']', ATOM);
  }

  /** The value rounded down in its unit. */
  public static Formula floor(Formula value) {
    return call("floor", value);
  }

  /** The square root of the sum of the values' squares, ex. the length of a vector. */
  public static Formula hypot(Formula first, Formula second, Formula... rest) {
    return call("hypot", first, second, rest);
  }

  /**
   * {@code ifTrue} while the condition is true, otherwise {@code ifFalse}, in the first one's unit.
   * Only the chosen value counts, so {@code ifElse(speed.greaterThan(0.1), current.div(speed),
   * of(0))} has a value while the speed is 0.
   */
  public static Formula ifElse(Condition condition, Formula ifTrue, Formula ifFalse) {
    // Conditionals group from the right, so only one in the condition needs parentheses
    return new Formula(
        wrap(condition.toString(), condition.precedence == CONDITIONAL)
            + " ? "
            + ifTrue.text
            + " : "
            + ifFalse.text,
        CONDITIONAL);
  }

  /** The sum of the value over time in seconds, ex. distance from velocity. */
  public static Formula integral(Formula value) {
    return call("integral", value);
  }

  /** The largest value, in the first value's unit. */
  public static Formula max(Formula first, Formula second, Formula... rest) {
    return call("max", first, second, rest);
  }

  /** The largest value since the first one, including the current value. */
  public static Formula maxOverTime(Formula value) {
    return call("max_over_time", value);
  }

  /**
   * The largest value over the last {@code window}, including the current value. It has no value
   * until a full window was logged.
   */
  public static Formula maxOverTime(Formula value, Time window) {
    return call("max_over_time", value, of(window));
  }

  /** The smallest value, in the first value's unit. */
  public static Formula min(Formula first, Formula second, Formula... rest) {
    return call("min", first, second, rest);
  }

  /** The smallest value since the first one, including the current value. */
  public static Formula minOverTime(Formula value) {
    return call("min_over_time", value);
  }

  /**
   * The smallest value over the last {@code window}, including the current value. It has no value
   * until a full window was logged.
   */
  public static Formula minOverTime(Formula value, Time window) {
    return call("min_over_time", value, of(window));
  }

  /** A number without a unit. */
  public static Formula of(double value) {
    return number(value, "");
  }

  /** A number in a unit, ex. {@code of(2, Inches)}. */
  public static Formula of(double value, Unit unit) {
    var unitText = unitText(unit);
    if (unitText != null) {
      return number(value, unitText);
    }
    // Units the language doesn't have are written in their base unit, ex. Gs in m/s^2
    var base = unit.getBaseUnit();
    var baseText = unitText(base);
    return number(unit.toBaseUnits(value), baseText == null ? unit.name() : baseText);
  }

  /** A measure, ex. {@code of(Inches.of(2))}. */
  public static Formula of(Measure<?> value) {
    return of(value.magnitude(), value.unit());
  }

  /** The value rounded to the nearest integer in its unit, halves away from zero. */
  public static Formula round(Formula value) {
    return call("round", value);
  }

  /**
   * The value rounded in its unit to a nonnegative number of decimal places, halves away from zero.
   */
  public static Formula round(Formula value, int decimals) {
    return call("round", value, of(decimals));
  }

  /** -1, 0, or 1 for negative, zero, or positive values, without a unit. */
  public static Formula sign(Formula value) {
    return call("sign", value);
  }

  /** The sine of an angle. */
  public static Formula sin(Formula angle) {
    return call("sin", angle);
  }

  /** The square root, its unit's powers are halved. */
  public static Formula sqrt(Formula value) {
    return call("sqrt", value);
  }

  /**
   * The seconds the condition was true the latest time, counting up while it is and keeping that
   * time's length after it ends, ex. {@code time(Condition.entryEquals("Shooter/State",
   * ShooterState.SCORE))} for how long scoring took.
   */
  public static Formula time(Condition condition) {
    return call("time", new Formula(condition.toString(), ATOM));
  }

  /** The seconds the condition was true since the first value, ex. time spent defending. */
  public static Formula totalTime(Condition condition) {
    return call("total_time", new Formula(condition.toString(), ATOM));
  }

  /** An angle that keeps counting past a full turn instead of wrapping, ex. a gyro's heading. */
  public static Formula unwrap(Formula angle) {
    return call("unwrap", angle);
  }

  /** An angle wrapped to a half turn either way, ex. 190° is -170°. */
  public static Formula wrap(Formula angle) {
    return call("wrap", angle);
  }

  /** Add the powers of the named units a unit is made of, {@code false} if one isn't named. */
  private static boolean addFactors(Unit unit, int power, Map<String, Integer> powers) {
    var symbol = symbol(unit.name());
    if (symbol != null) {
      powers.merge(symbol, power, Integer::sum);
      return true;
    }
    // Only units made by combining others, derived ones like Gs have their own name and scale
    if (unit instanceof PerUnit<?, ?> per
        && unit.name().equals(per.numerator().name() + " per " + per.denominator().name())) {
      return addFactors(per.numerator(), power, powers)
          && addFactors(per.denominator(), -power, powers);
    }
    if (unit instanceof MultUnit<?, ?> mult
        && unit.name().equals(mult.unitA().name() + "-" + mult.unitB().name())) {
      return addFactors(mult.unitA(), power, powers) && addFactors(mult.unitB(), power, powers);
    }
    return unit.name().equals(NO_UNIT);
  }

  private static Formula call(String name, Formula... arguments) {
    var joined = new StringJoiner(", ", name + "(", ")");
    for (var argument : arguments) {
      joined.add(argument.text);
    }
    return new Formula(joined.toString(), ATOM);
  }

  private static Formula call(String name, Formula first, Formula second, Formula[] rest) {
    var arguments = new Formula[rest.length + 2];
    arguments[0] = first;
    arguments[1] = second;
    System.arraycopy(rest, 0, arguments, 2, rest.length);
    return call(name, arguments);
  }

  /** A number, negative numbers are negations so they keep their sign next to {@code ^}. */
  private static Formula number(double value, String unitText) {
    if (value < 0) {
      return number(-value, unitText).negate();
    }
    var unit = unitText.isEmpty() ? "" : "[" + unitText + "]";
    return new Formula(formatNumber(value) + unit, ATOM);
  }

  /** The symbol of a unit the language has, by its WPILib name, or {@code null}. */
  private static @Nullable String symbol(String name) {
    return switch (name) {
      case "Meter" -> "m";
      case "Centimeter" -> "cm";
      case "Millimeter" -> "mm";
      case "Inch" -> "in";
      case "Foot" -> "ft";
      case "Kilogram" -> "kg";
      case "Gram" -> "g";
      case "Pound" -> "lb";
      case "Second" -> "s";
      case "Millisecond" -> "ms";
      case "Microsecond" -> "us";
      case "Minute" -> "min";
      case "Amp" -> "A";
      case "Milliamp" -> "mA";
      case "Kelvin" -> "K";
      case "Celsius" -> "°C";
      case "Fahrenheit" -> "°F";
      case "Radian" -> "rad";
      case "Degree" -> "deg";
      case "Rotation", "Revolution" -> "rot";
      case "Volt" -> "V";
      case "Millivolt" -> "mV";
      case "Newton" -> "N";
      case "Joule" -> "J";
      case "Watt" -> "W";
      case "Hertz" -> "Hz";
      default -> null;
    };
  }

  private static String wrap(Formula formula, boolean parentheses) {
    return wrap(formula.text, parentheses);
  }

  private static String wrap(String text, boolean parentheses) {
    return parentheses ? "(" + text + ")" : text;
  }

  /**
   * Two expressions joined by an operator that binds as tightly as {@code own}, with parentheses
   * where precedence needs them.
   */
  static String binary(
      String left,
      int leftPrecedence,
      String operator,
      int own,
      String right,
      int rightPrecedence) {
    // `^` groups from the right, comparisons don't chain, and the others group from the left
    boolean power = own == POWER;
    boolean leftParentheses =
        (power || own == COMPARISON) ? leftPrecedence <= own : leftPrecedence < own;
    boolean rightParentheses = power ? rightPrecedence < NEGATION : rightPrecedence <= own;
    return wrap(left, leftParentheses) + " " + operator + " " + wrap(right, rightParentheses);
  }

  /**
   * A number in the shortest text that reads back as the same double, like JavaScript writes it.
   */
  static String formatNumber(double value) {
    if (value == 0) {
      return "0";
    }
    if (!Double.isFinite(value)) {
      // Not a number in formulas, so Studio shows the formula's error
      return Double.isNaN(value) ? "NaN" : value > 0 ? "Infinity" : "-Infinity";
    }
    var decimal = new BigDecimal(Double.toString(value)).stripTrailingZeros();
    // The value is 0.ddd times 10 to this
    int exponent = decimal.precision() - decimal.scale();
    if (exponent > -6 && exponent <= 21) {
      return decimal.toPlainString();
    }
    var digits = decimal.unscaledValue().abs().toString();
    var mantissa = digits.length() == 1 ? digits : digits.charAt(0) + "." + digits.substring(1);
    return (value < 0 ? "-" : "")
        + mantissa
        + "e"
        + (exponent - 1 < 0 ? "-" : "+")
        + Math.abs(exponent - 1);
  }

  /** {@code !} before an expression, with parentheses around anything but an atom or {@code !}. */
  static String not(String operand, int precedence) {
    return "!" + wrap(operand, precedence < NEGATION && precedence != NOT);
  }

  /**
   * A unit's text in the formula language, ex. {@code m/s^2} for {@code MetersPerSecondPerSecond},
   * or {@code null} when the language doesn't have it.
   */
  static @Nullable String unitText(Unit unit) {
    var powers = new LinkedHashMap<String, Integer>();
    if (!addFactors(unit, 1, powers)) {
      return null;
    }
    var numerator = new StringJoiner("*");
    var denominator = new StringJoiner("*");
    for (var factor : powers.entrySet()) {
      int power = factor.getValue();
      if (power != 0) {
        int shown = Math.abs(power);
        (power > 0 ? numerator : denominator)
            .add(shown == 1 ? factor.getKey() : factor.getKey() + "^" + shown);
      }
    }
    if (denominator.length() == 0) {
      return numerator.toString();
    }
    return (numerator.length() == 0 ? "1" : numerator.toString()) + "/" + denominator;
  }

  private final String text;

  private final int precedence;

  private Formula(String text, int precedence) {
    this.text = text;
    this.precedence = precedence;
  }

  /** This divided by a number. */
  public Formula div(double other) {
    return div(of(other));
  }

  /** This divided by {@code other}. */
  public Formula div(Formula other) {
    return binary("/", PRODUCT, other);
  }

  /** This divided by a measure. */
  public Formula div(Measure<?> other) {
    return div(of(other));
  }

  @Override
  public boolean equals(@Nullable Object other) {
    return other instanceof Formula formula && text.equals(formula.text);
  }

  /** Whether this is more than a number. */
  public Condition greaterThan(double other) {
    return greaterThan(of(other));
  }

  /** Whether this is more than {@code other}. */
  public Condition greaterThan(Formula other) {
    return compare(">", other);
  }

  /** Whether this is more than a measure. */
  public Condition greaterThan(Measure<?> other) {
    return greaterThan(of(other));
  }

  /** Whether this is at least a number. */
  public Condition greaterThanOrEqualTo(double other) {
    return greaterThanOrEqualTo(of(other));
  }

  /** Whether this is at least {@code other}. */
  public Condition greaterThanOrEqualTo(Formula other) {
    return compare(">=", other);
  }

  /** Whether this is at least a measure. */
  public Condition greaterThanOrEqualTo(Measure<?> other) {
    return greaterThanOrEqualTo(of(other));
  }

  @Override
  public int hashCode() {
    return text.hashCode();
  }

  /**
   * Whether this is exactly a number, see {@link #isNear(Formula, Formula)} for measured values.
   */
  public Condition isEqualTo(double other) {
    return isEqualTo(of(other));
  }

  /** Whether this is exactly {@code other}, see {@link #isNear(Formula, Formula)}. */
  public Condition isEqualTo(Formula other) {
    return compare("==", other);
  }

  /** Whether this is exactly a measure, see {@link #isNear(Formula, Formula)}. */
  public Condition isEqualTo(Measure<?> other) {
    return isEqualTo(of(other));
  }

  /**
   * Whether this exactly equals one of the values, like {@link #isEqualTo(Formula)} with each, ex.
   * {@code entry("Auto/Routine").isIn(of(1), of(3))}.
   */
  public Condition isIn(Formula first, Formula... rest) {
    var list = new StringJoiner(", ", "[", "]");
    list.add(first.text);
    for (var value : rest) {
      list.add(value.text);
    }
    // Comparisons don't chain, so one on the left needs parentheses
    return new Condition(wrap(this, precedence <= COMPARISON) + " in " + list, COMPARISON);
  }

  /** Whether this is within {@code tolerance} of a number, like {@code MathUtil.isNear()}. */
  public Condition isNear(double other, double tolerance) {
    return isNear(of(other), of(tolerance));
  }

  /**
   * Whether this is less than {@code tolerance} away from {@code other}, like {@code
   * MathUtil.isNear()}. Angles aren't wrapped, compare {@code wrap(a.minus(b))} with 0 for that.
   */
  public Condition isNear(Formula other, Formula tolerance) {
    return new Condition(call("near", this, other, tolerance).text, ATOM);
  }

  /** Whether this is within {@code tolerance} of {@code other}, ex. {@code Inches.of(1)}. */
  public Condition isNear(Formula other, Measure<?> tolerance) {
    return isNear(other, of(tolerance));
  }

  /** Whether this is within {@code tolerance} of a measure. */
  public Condition isNear(Measure<?> other, Measure<?> tolerance) {
    return isNear(of(other), of(tolerance));
  }

  /** Whether this isn't exactly a number. */
  public Condition isNotEqualTo(double other) {
    return isNotEqualTo(of(other));
  }

  /** Whether this isn't exactly {@code other}. */
  public Condition isNotEqualTo(Formula other) {
    return compare("!=", other);
  }

  /** Whether this isn't exactly a measure. */
  public Condition isNotEqualTo(Measure<?> other) {
    return isNotEqualTo(of(other));
  }

  /** Whether this is less than a number. */
  public Condition lessThan(double other) {
    return lessThan(of(other));
  }

  /** Whether this is less than {@code other}. */
  public Condition lessThan(Formula other) {
    return compare("<", other);
  }

  /** Whether this is less than a measure. */
  public Condition lessThan(Measure<?> other) {
    return lessThan(of(other));
  }

  /** Whether this is at most a number. */
  public Condition lessThanOrEqualTo(double other) {
    return lessThanOrEqualTo(of(other));
  }

  /** Whether this is at most {@code other}. */
  public Condition lessThanOrEqualTo(Formula other) {
    return compare("<=", other);
  }

  /** Whether this is at most a measure. */
  public Condition lessThanOrEqualTo(Measure<?> other) {
    return lessThanOrEqualTo(of(other));
  }

  /** This minus a number. */
  public Formula minus(double other) {
    return minus(of(other));
  }

  /** This minus {@code other}. */
  public Formula minus(Formula other) {
    return binary("-", SUM, other);
  }

  /** This minus a measure. */
  public Formula minus(Measure<?> other) {
    return minus(of(other));
  }

  /** The remainder of dividing this by a number, with this's sign, like Java's {@code %}. */
  public Formula mod(double other) {
    return mod(of(other));
  }

  /**
   * The remainder of dividing this by {@code other}, with this's sign, like Java's {@code %}. Both
   * must measure the same thing, and the result is in this's unit.
   */
  public Formula mod(Formula other) {
    return binary("%", PRODUCT, other);
  }

  /** The remainder of dividing this by a measure, ex. {@code Degrees.of(360)}. */
  public Formula mod(Measure<?> other) {
    return mod(of(other));
  }

  /** The negative of this. */
  public Formula negate() {
    return new Formula("-" + wrap(this, precedence < NEGATION), NEGATION);
  }

  /** This plus a number. */
  public Formula plus(double other) {
    return plus(of(other));
  }

  /** This plus {@code other}. */
  public Formula plus(Formula other) {
    return binary("+", SUM, other);
  }

  /** This plus a measure. */
  public Formula plus(Measure<?> other) {
    return plus(of(other));
  }

  /** This to the power of a number, an integer when this has a unit. */
  public Formula pow(double exponent) {
    return pow(of(exponent));
  }

  /** This to the power of {@code exponent}, which has no unit. */
  public Formula pow(Formula exponent) {
    return binary("^", POWER, exponent);
  }

  /** This times a number. */
  public Formula times(double other) {
    return times(of(other));
  }

  /** This times {@code other}. */
  public Formula times(Formula other) {
    return binary("*", PRODUCT, other);
  }

  /** This times a measure. */
  public Formula times(Measure<?> other) {
    return times(of(other));
  }

  /** The formula's text, ex. {@code derivative(`/Drive/Velocity`)}. */
  @Override
  public String toString() {
    return text;
  }

  private Formula binary(String operator, int own, Formula right) {
    return new Formula(binary(text, precedence, operator, own, right.text, right.precedence), own);
  }

  private Condition compare(String operator, Formula right) {
    return new Condition(
        binary(text, precedence, operator, COMPARISON, right.text, right.precedence), COMPARISON);
  }
}
