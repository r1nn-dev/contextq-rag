package com.r1nn.contextq.auth.dto;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * Signup password rule (policy §1.1): 8~64 characters, at most 72 UTF-8 bytes, at least one letter
 * and one digit. Null is left to {@code @NotNull}.
 *
 * <p>72 bytes is the input limit of BCrypt, which throws above it; without this check a mostly
 * Korean password within 64 characters (3 bytes each) passed validation and the signup failed with
 * 500.
 */
@Documented
@Constraint(validatedBy = PasswordRule.Validator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface PasswordRule {

  int MAX_BYTES = 72;

  String message() default SignupRequest.PASSWORD_MESSAGE;

  Class<?>[] groups() default {};

  Class<? extends Payload>[] payload() default {};

  class Validator implements ConstraintValidator<PasswordRule, String> {

    private static final Pattern SHAPE = Pattern.compile("^(?=.*[A-Za-z])(?=.*\\d).{8,64}$");

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
      return value == null
          || (SHAPE.matcher(value).matches()
              && value.getBytes(StandardCharsets.UTF_8).length <= MAX_BYTES);
    }
  }
}
