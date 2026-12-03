package com.r1nn.contextq.chat.dto;

import com.r1nn.contextq.common.text.CodePoints;
import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Question length after trim: 1~1,000 characters (policy §5.1, api-spec §3.1), and no NUL or lone
 * surrogate.
 *
 * <p>Trim uses Unicode white space like ai-server (pydantic {@code strip_whitespace}), not Java's
 * {@link String#strip}: otherwise a question of only NBSP passed here and ai-server rejected it,
 * which surfaced as 503 instead of 400. NUL cannot be stored in PostgreSQL {@code text}, and
 * ai-server rejects a lone surrogate the same way it rejected NBSP.
 */
@Documented
@Constraint(validatedBy = QuestionText.Validator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface QuestionText {

  int MAX_LENGTH = 1000;

  String message() default "질문은 공백을 제외하고 1~1,000자여야 합니다.";

  Class<?>[] groups() default {};

  Class<? extends Payload>[] payload() default {};

  /** NUL or a lone surrogate: the user fixes both the same way. */
  String INVALID_CHARACTER_MESSAGE = "질문에 사용할 수 없는 문자가 있습니다.";

  class Validator implements ConstraintValidator<QuestionText, String> {

    /** Trims Unicode white space at both ends (same set as Python {@code str.isspace}). */
    public static String strip(String value) {
      int start = 0;
      int end = value.length();
      while (start < end && isSpace(value.codePointAt(start))) {
        start += Character.charCount(value.codePointAt(start));
      }
      while (end > start && isSpace(value.codePointBefore(end))) {
        end -= Character.charCount(value.codePointBefore(end));
      }
      return value.substring(start, end);
    }

    private static boolean isSpace(int codePoint) {
      return Character.isWhitespace(codePoint)
          || Character.isSpaceChar(codePoint) // NBSP, U+2007, U+202F, …
          || codePoint == 0x85;
    }

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
      if (value == null) {
        return false;
      }
      if (value.indexOf(0) >= 0 || CodePoints.hasLoneSurrogate(value)) {
        context.disableDefaultConstraintViolation();
        context
            .buildConstraintViolationWithTemplate(INVALID_CHARACTER_MESSAGE)
            .addConstraintViolation();
        return false;
      }
      String trimmed = strip(value);
      int length = trimmed.codePointCount(0, trimmed.length());
      return length >= 1 && length <= MAX_LENGTH;
    }
  }
}
