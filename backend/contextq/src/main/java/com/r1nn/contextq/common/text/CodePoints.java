package com.r1nn.contextq.common.text;

/**
 * Character limits counted in Unicode code points, the unit used by the policy ("N자"), by
 * PostgreSQL {@code VARCHAR(n)} and by ai-server's pydantic {@code max_length}.
 *
 * <p>{@link String#substring} counts UTF-16 units, so a cut can split an emoji's surrogate pair.
 * ai-server rejects the lone surrogate with 400 and PostgreSQL stores it as {@code ?}.
 */
public final class CodePoints {

  private CodePoints() {}

  /** First {@code max} code points of {@code value}; null and shorter values are returned as is. */
  public static String truncate(String value, int max) {
    if (value == null || value.length() <= max) {
      return value; // UTF-16 length bounds the code point count from above
    }
    if (value.codePointCount(0, value.length()) <= max) {
      return value;
    }
    return value.substring(0, value.offsetByCodePoints(0, max));
  }
}
