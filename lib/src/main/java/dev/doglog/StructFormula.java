package dev.doglog;

import com.google.errorprone.annotations.Immutable;
import java.util.StringJoiner;
import org.jspecify.annotations.Nullable;

/**
 * A formula that makes a WPILib struct, which DogLog Studio calculates a struct computed entry
 * with, ex. a {@code Pose2d} from logged numbers. Widgets show it like a logged struct of the same
 * type. Log one with {@link DogLog#computed(String, StructFormula)}.
 *
 * <p>Each argument is converted to meters or radians. Numbers without a unit, and lengths whose
 * unit isn't known, are read in them, but an angle's unit must be known, ex. {@code
 * Formula.entry("Gyro/Yaw", Degrees)}. A struct has no value while one of its arguments is missing.
 *
 * <p>{@link #toString()} returns the formula's text in the {@code @team581/log-formula} language.
 */
@Immutable
public final class StructFormula {
  /** A position and heading on the field. */
  public static StructFormula pose2d(Formula x, Formula y, Formula angle) {
    return call("Pose2d", x, y, angle);
  }

  /**
   * A position and rotation in 3D, with the rotation from {@link #rotation3d(Formula, Formula,
   * Formula)}.
   */
  public static StructFormula pose3d(
      Formula x, Formula y, Formula z, Formula roll, Formula pitch, Formula yaw) {
    return call("Pose3d", x, y, z, roll, pitch, yaw);
  }

  /** A rotation on the field. */
  public static StructFormula rotation2d(Formula angle) {
    return call("Rotation2d", angle);
  }

  /**
   * A rotation in 3D by {@code roll} around X, then {@code pitch} around Y, then {@code yaw} around
   * Z, each around the fixed axes, like {@code new Rotation3d(roll, pitch, yaw)}.
   */
  public static StructFormula rotation3d(Formula roll, Formula pitch, Formula yaw) {
    return call("Rotation3d", roll, pitch, yaw);
  }

  /** A position on the field. */
  public static StructFormula translation2d(Formula x, Formula y) {
    return call("Translation2d", x, y);
  }

  /** A position in 3D. */
  public static StructFormula translation3d(Formula x, Formula y, Formula z) {
    return call("Translation3d", x, y, z);
  }

  private static StructFormula call(String name, Formula... fields) {
    var joined = new StringJoiner(", ", name + "(", ")");
    for (var field : fields) {
      joined.add(field.toString());
    }
    return new StructFormula(joined.toString());
  }

  private final String text;

  private StructFormula(String text) {
    this.text = text;
  }

  @Override
  public boolean equals(@Nullable Object other) {
    return other instanceof StructFormula formula && text.equals(formula.text);
  }

  @Override
  public int hashCode() {
    return text.hashCode();
  }

  /** The formula's text, ex. {@code Pose2d(Drive.X, Drive.Y, Gyro.Yaw[deg])}. */
  @Override
  public String toString() {
    return text;
  }
}
