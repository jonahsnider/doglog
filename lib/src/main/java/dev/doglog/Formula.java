package dev.doglog;

import com.google.common.collect.ImmutableMap;
import com.google.errorprone.annotations.Immutable;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.StringJoiner;
import org.jspecify.annotations.Nullable;
import org.wpilib.units.Measure;
import org.wpilib.units.MultUnit;
import org.wpilib.units.PerUnit;
import org.wpilib.units.Unit;

/**
 * A formula that DogLog Studio calculates a computed entry with, from the values of other entries.
 * Log one with {@link DogLog#computed(String, Formula)}.
 *
 * <p>Build formulas from entries and numbers with the static methods and the arithmetic methods,
 * ex. {@code abs(entry("Arm/Position").minus(entry("Arm/Target"))).minus(Inches.of(2))}. Studio
 * converts between units, so values with different units of the same measure can be combined.
 *
 * <p>{@link #toString()} returns the formula's text in the {@code @team581/log-formula} language.
 */
@Immutable
public final class Formula {
  /** The entry type formulas are logged with. */
  static final String TYPE = "log-formula.v1";

  // How tightly each kind of expression binds, see `format()` in @team581/log-formula
  private static final int SUM = 1;
  private static final int PRODUCT = 2;
  private static final int NEGATION = 3;
  private static final int POWER = 4;
  private static final int ATOM = 5;

  /** Symbols of the units the language has, by WPILib unit name. */
  private static final Map<String, String> SYMBOLS =
      ImmutableMap.ofEntries(
          Map.entry("Meter", "m"),
          Map.entry("Centimeter", "cm"),
          Map.entry("Millimeter", "mm"),
          Map.entry("Inch", "in"),
          Map.entry("Foot", "ft"),
          Map.entry("Kilogram", "kg"),
          Map.entry("Gram", "g"),
          Map.entry("Pound", "lb"),
          Map.entry("Second", "s"),
          Map.entry("Millisecond", "ms"),
          Map.entry("Microsecond", "us"),
          Map.entry("Minute", "min"),
          Map.entry("Amp", "A"),
          Map.entry("Milliamp", "mA"),
          Map.entry("Kelvin", "K"),
          Map.entry("Celsius", "°C"),
          Map.entry("Fahrenheit", "°F"),
          Map.entry("Radian", "rad"),
          Map.entry("Degree", "deg"),
          Map.entry("Rotation", "rot"),
          Map.entry("Revolution", "rot"),
          Map.entry("Volt", "V"),
          Map.entry("Millivolt", "mV"),
          Map.entry("Newton", "N"),
          Map.entry("Joule", "J"),
          Map.entry("Watt", "W"),
          Map.entry("Hertz", "Hz"));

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

  /** The value rounded up, for numbers without a unit. */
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

  /** The value rounded down, for numbers without a unit. */
  public static Formula floor(Formula value) {
    return call("floor", value);
  }

  /** The square root of the sum of the values' squares, ex. the length of a vector. */
  public static Formula hypot(Formula first, Formula second, Formula... rest) {
    return call("hypot", first, second, rest);
  }

  /** The sum of the value over time in seconds, ex. distance from velocity. */
  public static Formula integral(Formula value) {
    return call("integral", value);
  }

  /** The largest value, in the first value's unit. */
  public static Formula max(Formula first, Formula second, Formula... rest) {
    return call("max", first, second, rest);
  }

  /** The smallest value, in the first value's unit. */
  public static Formula min(Formula first, Formula second, Formula... rest) {
    return call("min", first, second, rest);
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

  /**
   * The value rounded to the nearest integer, halves away from zero, for numbers without a unit.
   */
  public static Formula round(Formula value) {
    return call("round", value);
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
    var symbol = SYMBOLS.get(unit.name());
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

  private static String wrap(Formula formula, boolean parentheses) {
    return parentheses ? "(" + formula.text + ")" : formula.text;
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

  @Override
  public int hashCode() {
    return text.hashCode();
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
    // `^` groups from the right, the others from the left
    boolean power = own == POWER;
    boolean leftParentheses = power ? precedence <= own : precedence < own;
    boolean rightParentheses = power ? right.precedence < NEGATION : right.precedence <= own;
    return new Formula(
        wrap(this, leftParentheses) + " " + operator + " " + wrap(right, rightParentheses), own);
  }
}
