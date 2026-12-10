package dev.doglog;

import com.google.errorprone.annotations.Immutable;
import java.util.StringJoiner;
import org.jspecify.annotations.Nullable;

/**
 * A formula that's true or false, which DogLog Studio calculates a boolean computed entry with. Log
 * one with {@link DogLog#computed(String, Condition)}.
 *
 * <p>Make one by comparing formulas, ex. {@code Formula.entry("Arm/Error").lessThan(Inches.of(2))},
 * or from a logged boolean with {@link #entry(String)}, then combine them with {@link
 * #and(Condition)}, {@link #or(Condition)}, and {@link #not()}.
 *
 * <p>{@link #toString()} returns the formula's text in the {@code @team581/log-formula} language.
 */
@Immutable
public final class Condition {
  /**
   * A logged boolean entry's value.
   *
   * @param key The entry's key, ex. {@code "Intake/HasPiece"}.
   */
  public static Condition entry(String key) {
    return new Condition(Formula.entry(key).toString(), Formula.ATOM);
  }

  /**
   * Whether a logged string entry's value has {@code part} in it, matching case.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryContains(String key, String part) {
    return textCall("contains", key, part);
  }

  /**
   * Whether a logged string entry's value ends with {@code suffix}, matching case.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryEndsWith(String key, String suffix) {
    return textCall("ends_with", key, suffix);
  }

  /**
   * Whether a logged enum entry's value is {@code value}, ex. {@code entryEquals("Shooter/State",
   * ShooterState.SCORE)}.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryEquals(String key, Enum<?> value) {
    return entryEquals(key, value.name());
  }

  /**
   * Whether a logged string entry's value is exactly {@code value}, ex. a state machine's state.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryEquals(String key, String value) {
    return new Condition(
        Formula.binary(
            Formula.entry(key).toString(),
            Formula.ATOM,
            "==",
            Formula.COMPARISON,
            literal(value),
            Formula.ATOM),
        Formula.COMPARISON);
  }

  /**
   * Whether a logged enum entry's value is one of {@code values}, ex. {@code
   * entryIn("Shooter/State", ShooterState.SCORE_HIGH, ShooterState.SCORE_LOW)}.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryIn(String key, Enum<?> first, Enum<?>... rest) {
    var names = new String[rest.length];
    for (int i = 0; i < rest.length; i++) {
      names[i] = rest[i].name();
    }
    return entryIn(key, first.name(), names);
  }

  /**
   * Whether a logged string entry's value is exactly one of {@code values}.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryIn(String key, String first, String... rest) {
    var list = new StringJoiner(", ", "[", "]");
    list.add(literal(first));
    for (var value : rest) {
      list.add(literal(value));
    }
    return new Condition(Formula.entry(key) + " in " + list, Formula.COMPARISON);
  }

  /**
   * Whether a logged string entry's value starts with {@code prefix}, matching case, ex. {@code
   * entryStartsWith("Shooter/State", "SCORE")} for every scoring state.
   *
   * @param key The entry's key, ex. {@code "Shooter/State"}.
   */
  public static Condition entryStartsWith(String key, String prefix) {
    return textCall("starts_with", key, prefix);
  }

  /** Text in double quotes. */
  private static String literal(String value) {
    return '"' + value.replace("\\", "\\\\").replace("\"", "\\\"") + '"';
  }

  private static Condition textCall(String name, String key, String text) {
    return new Condition(
        name + "(" + Formula.entry(key) + ", " + literal(text) + ")", Formula.ATOM);
  }

  private final String text;

  final int precedence;

  Condition(String text, int precedence) {
    this.text = text;
    this.precedence = precedence;
  }

  /** Whether this and {@code other} are both true. */
  public Condition and(Condition other) {
    return binary("&&", Formula.AND, other);
  }

  @Override
  public boolean equals(@Nullable Object other) {
    return other instanceof Condition condition && text.equals(condition.text);
  }

  @Override
  public int hashCode() {
    return text.hashCode();
  }

  /** Whether this is the same as {@code other}, both true or both false. */
  public Condition isEqualTo(Condition other) {
    return binary("==", Formula.COMPARISON, other);
  }

  /** Whether this is different from {@code other}, exactly one of them true. */
  public Condition isNotEqualTo(Condition other) {
    return binary("!=", Formula.COMPARISON, other);
  }

  /** Whether this is false. */
  public Condition not() {
    return new Condition(Formula.not(text, precedence), Formula.NOT);
  }

  /** Whether this or {@code other} is true. */
  public Condition or(Condition other) {
    return binary("||", Formula.OR, other);
  }

  /** The formula's text, ex. {@code `/Arm/Error` < 2[in]}. */
  @Override
  public String toString() {
    return text;
  }

  private Condition binary(String operator, int own, Condition right) {
    return new Condition(
        Formula.binary(text, precedence, operator, own, right.text, right.precedence), own);
  }
}
