package com.r1nn.contextq.global.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.exc.MismatchedInputException;
import tools.jackson.databind.json.JsonMapper;

class JacksonConfigTest {

  record Body(String question) {}

  private final JsonMapper mapper = mapper();

  private static JsonMapper mapper() {
    JsonMapper.Builder builder = JsonMapper.builder();
    new JacksonConfig().strictTextualFields().customize(builder);
    return builder.build();
  }

  @Test
  void numberAndBooleanAreNotCoercedToString() {
    assertThatThrownBy(() -> mapper.readValue("{\"question\":123}", Body.class))
        .isInstanceOf(MismatchedInputException.class);
    assertThatThrownBy(() -> mapper.readValue("{\"question\":1.5}", Body.class))
        .isInstanceOf(MismatchedInputException.class);
    assertThatThrownBy(() -> mapper.readValue("{\"question\":true}", Body.class))
        .isInstanceOf(MismatchedInputException.class);
  }

  @Test
  void stringsAndNullStillBind() {
    assertThat(mapper.readValue("{\"question\":\"q\"}", Body.class).question()).isEqualTo("q");
    assertThat(mapper.readValue("{\"question\":null}", Body.class).question()).isNull();
  }
}
