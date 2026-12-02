package dev.doglog;

import com.google.errorprone.annotations.Immutable;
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

  private final String text;

  private final int precedence;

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
