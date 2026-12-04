package com.r1nn.contextq.admin.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.r1nn.contextq.TestcontainersConfiguration;
import com.r1nn.contextq.admin.service.IngestProfile;
import com.r1nn.contextq.support.AiServerStub;
import com.r1nn.contextq.support.AiServerStub.StubResponse;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Outside local·staging (prod·loadtest) re-ingest is blocked before ai-server (api-spec §5.1·§5.2).
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class AdminIngestProfileTest {

  static final AiServerStub STUB = new AiServerStub();

  @DynamicPropertySource
  static void aiServer(DynamicPropertyRegistry registry) {
    registry.add("ai-server.base-url", STUB::baseUrl);
  }

  @AfterAll
  static void stop() {
    STUB.close();
  }

  @Autowired private MockMvc mockMvc;
  @MockitoBean private IngestProfile ingestProfile;

  @BeforeEach
  void setUp() {
    STUB.reset();
    given(ingestProfile.enabled()).willReturn(false);
  }

  @Test
  void ingestIsForbiddenWithoutCallingAiServer() throws Exception {
    mockMvc
        .perform(post("/api/v1/admin/index/ingest/langchain_v1x").with(user("1").roles("ADMIN")))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("FORBIDDEN_IN_PROFILE"));

    assertThat(STUB.count("/internal/v1/pipeline/ingest")).isZero();
  }

  @Test
  void indexStatusReportsIngestDisabled() throws Exception {
    STUB.on("GET", "/internal/v1/index/status", r -> StubResponse.json(200, "{\"sources\":[]}"));

    mockMvc
        .perform(get("/api/v1/admin/index/status").with(user("1").roles("ADMIN")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.ingestEnabled").value(false));
  }
}
