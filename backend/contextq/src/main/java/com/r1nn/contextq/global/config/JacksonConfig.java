package com.r1nn.contextq.global.config;

import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.type.LogicalType;

/**
 * String fields of request bodies accept only JSON strings. By default Jackson turns {@code 123} or
 * {@code true} into {@code "123"}, so a client sending the wrong type got a 200 instead of {@code
 * INVALID_REQUEST} (api-spec §3.1 history 규칙: content가 문자열이 아니면 400).
 */
@Configuration
public class JacksonConfig {

  @Bean
  JsonMapperBuilderCustomizer strictTextualFields() {
    return builder ->
        builder.withCoercionConfig(
            LogicalType.Textual,
            cfg ->
                cfg.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                    .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                    .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail));
  }
}
