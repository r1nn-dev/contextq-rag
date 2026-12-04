package com.r1nn.contextq.admin.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.r1nn.contextq.TestcontainersConfiguration;
import com.r1nn.contextq.support.AiServerStub;
import com.r1nn.contextq.support.AiServerStub.Recorded;
import com.r1nn.contextq.support.AiServerStub.StubResponse;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * {@code POST /api/v1/admin/index/ingest/{sourceKey}} against a stub ai-server (api-spec
 * §5.2·§6.4).
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "ai-server.internal-token=tok")
@AutoConfigureMockMvc
class AdminIngestControllerTest {

  static final AiServerStub STUB = new AiServerStub();
  static final String INTERNAL = "/internal/v1/pipeline/ingest";
  static final String URL = "/api/v1/admin/index/ingest/langchain_v1x";

  @DynamicPropertySource
  static void aiServer(DynamicPropertyRegistry registry) {
    registry.add("ai-server.base-url", STUB::baseUrl);
  }

  @AfterAll
  static void stop() {
    STUB.close();
  }

  @Autowired private MockMvc mockMvc;

  @BeforeEach
  void setUp() {
    STUB.reset();
  }

  static MockHttpServletRequestBuilder asAdmin(MockHttpServletRequestBuilder request) {
    return request.with(user("1").roles("ADMIN"));
  }

  @Test
  void adminStartsIngestAndGetsRunId() throws Exception {
    STUB.on("POST", INTERNAL, r -> StubResponse.json(202, "{\"runId\":9,\"status\":\"PENDING\"}"));

    mockMvc
        .perform(
            asAdmin(post(URL))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"acceptDrift\":true}"))
        .andExpect(status().isAccepted())
        .andExpect(jsonPath("$.success").value(true))
        .andExpect(jsonPath("$.message").value(AdminIndexController.INGEST_STARTED))
        .andExpect(jsonPath("$.data.ingestRunId").value(9));

    Recorded call = STUB.requests().getFirst();
    assertThat(call.header("X-Internal-Token")).isEqualTo("tok");
    assertThat(call.body())
        .contains("\"sourceKey\":\"langchain_v1x\"")
        .contains("\"acceptDrift\":true");
  }

  @Test
  void bodyIsOptionalAndAcceptDriftDefaultsToFalse() throws Exception {
    STUB.on("POST", INTERNAL, r -> StubResponse.json(202, "{\"runId\":10,\"status\":\"PENDING\"}"));

    mockMvc.perform(asAdmin(post(URL))).andExpect(status().isAccepted());

    assertThat(STUB.requests().getFirst().body()).contains("\"acceptDrift\":false");
  }

  @Test
  void aiServerErrorsMapToApiCodes() throws Exception {
    STUB.on(
        "POST",
        INTERNAL,
        r ->
            StubResponse.json(
                404, "{\"code\":\"SOURCE_NOT_FOUND\",\"message\":\"x\",\"request_id\":\"r\"}"));
    mockMvc
        .perform(asAdmin(post(URL)))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("SOURCE_NOT_FOUND"));

    STUB.on(
        "POST",
        INTERNAL,
        r ->
            StubResponse.json(
                409, "{\"code\":\"INGEST_IN_PROGRESS\",\"message\":\"x\",\"request_id\":\"r\"}"));
    mockMvc
        .perform(asAdmin(post(URL)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("INGEST_IN_PROGRESS"));
  }

  @Test
  void unregisteredRouteOrServerErrorIsServiceUnavailable() throws Exception {
    // ai-server with INGEST_ENABLED=false has no such route: FastAPI's plain 404
    STUB.on("POST", INTERNAL, r -> StubResponse.json(404, "{\"detail\":\"Not Found\"}"));
    mockMvc
        .perform(asAdmin(post(URL)))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.error.code").value("AI_UNAVAILABLE"));

    STUB.on("POST", INTERNAL, r -> StubResponse.json(500, "{}"));
    mockMvc
        .perform(asAdmin(post(URL)))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.error.code").value("AI_UNAVAILABLE"));
  }

  @Test
  void nonBooleanAcceptDriftIsInvalidRequest() throws Exception {
    mockMvc
        .perform(
            asAdmin(post(URL))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"acceptDrift\":\"yes\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    assertThat(STUB.count(INTERNAL)).isZero();
  }

  @Test
  void userIsForbiddenAndAnonymousIsUnauthorized() throws Exception {
    mockMvc
        .perform(post(URL).with(user("2")))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
    mockMvc
        .perform(post(URL))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTH_TOKEN_MISSING"));
    assertThat(STUB.count(INTERNAL)).isZero();
  }
}
