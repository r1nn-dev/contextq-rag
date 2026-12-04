package com.r1nn.contextq.chat.controller;

import static com.r1nn.contextq.support.ChatStreamTestSupport.CATALOG;
import static com.r1nn.contextq.support.ChatStreamTestSupport.newUser;
import static com.r1nn.contextq.support.ChatStreamTestSupport.singleBody;
import static com.r1nn.contextq.support.ChatStreamTestSupport.streamRequest;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.r1nn.contextq.TestcontainersConfiguration;
import com.r1nn.contextq.chat.domain.Conversation;
import com.r1nn.contextq.chat.domain.Message;
import com.r1nn.contextq.chat.domain.MessageStatus;
import com.r1nn.contextq.chat.repository.ConversationRepository;
import com.r1nn.contextq.chat.repository.MessageRepository;
import com.r1nn.contextq.chat.service.SourceCatalog;
import com.r1nn.contextq.support.AiServerStub;
import com.r1nn.contextq.support.AiServerStub.StubResponse;
import java.time.Instant;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

/** {@code DELETE /api/v1/conversations/{id}} (api-spec §4.3, policy §6.1, INV-11·14). */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ConversationDeleteTest {

  static final AiServerStub STUB = new AiServerStub();
  static final Instant T0 = Instant.parse("2026-12-05T01:00:00Z");

  @DynamicPropertySource
  static void aiServer(DynamicPropertyRegistry registry) {
    registry.add("ai-server.base-url", STUB::baseUrl);
  }

  @AfterAll
  static void stop() {
    STUB.close();
  }

  @Autowired private MockMvc mockMvc;
  @Autowired private SourceCatalog sourceCatalog;
  @Autowired private ConversationRepository conversations;
  @Autowired private MessageRepository messages;
  @Autowired private TransactionTemplate tx;
  @Autowired private JdbcTemplate jdbc;

  private long userId;

  @BeforeEach
  void setUp() {
    STUB.reset();
    sourceCatalog.invalidate();
    STUB.on("GET", "/internal/v1/sources", r -> StubResponse.json(200, CATALOG));
    userId = newUser(jdbc);
  }

  @Test
  void deletedConversationDisappearsFromListDetailAndFollowUps() throws Exception {
    Long kept = conversation(userId, MessageStatus.COMPLETED);
    Long gone = conversation(userId, MessageStatus.COMPLETED);

    mockMvc
        .perform(deleteAs(userId, gone))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.success").value(true))
        .andExpect(jsonPath("$.message").value("대화를 삭제했습니다."))
        .andExpect(jsonPath("$.data").isEmpty());

    mockMvc
        .perform(get("/api/v1/conversations").with(user(String.valueOf(userId))))
        .andExpect(jsonPath("$.data.items.length()").value(1))
        .andExpect(jsonPath("$.data.items[0].conversationId").value(kept));
    mockMvc
        .perform(get("/api/v1/conversations/" + gone).with(user(String.valueOf(userId))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("CONVERSATION_NOT_FOUND"));
    mockMvc
        .perform(streamRequest(userId, singleBody(gone, "이어서 질문", "langchain_v03")))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("CONVERSATION_NOT_FOUND"));
    assertThat(STUB.count("/internal/v1/chat/stream")).isZero();
  }

  @Test
  void messagesStaySoTodaysUsageDoesNotDrop() throws Exception {
    Long id = conversation(userId, MessageStatus.COMPLETED);
    String usage =
        "SELECT coalesce(sum(m.quota_cost), 0) FROM messages m"
            + " WHERE m.user_id = ? AND m.role = 'USER'";
    Long before = jdbc.queryForObject(usage, Long.class, userId);

    mockMvc.perform(deleteAs(userId, id)).andExpect(status().isOk());

    assertThat(jdbc.queryForObject(usage, Long.class, userId)).isEqualTo(before).isPositive();
    assertThat(
            jdbc.queryForObject("SELECT status FROM conversations WHERE id = ?", String.class, id))
        .isEqualTo("DELETED");
  }

  @Test
  void answerInProgressIsBusy() throws Exception {
    Long id = conversation(userId, MessageStatus.PENDING);

    mockMvc
        .perform(deleteAs(userId, id))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("CONVERSATION_BUSY"));
    assertThat(conversations.findById(id).orElseThrow().isVisibleTo(userId)).isTrue();
  }

  @Test
  void foreignMissingAndAlreadyDeletedAreNotFound() throws Exception {
    Long other = conversation(newUser(jdbc), MessageStatus.COMPLETED);
    Long mine = conversation(userId, MessageStatus.COMPLETED);
    mockMvc.perform(deleteAs(userId, mine)).andExpect(status().isOk());

    for (Long id : new Long[] {other, mine, Long.MAX_VALUE}) {
      mockMvc
          .perform(deleteAs(userId, id))
          .andExpect(status().isNotFound())
          .andExpect(jsonPath("$.error.code").value("CONVERSATION_NOT_FOUND"));
    }
    assertThat(conversations.findById(other).orElseThrow().getState().name()).isEqualTo("ACTIVE");
  }

  @Test
  void anonymousIsUnauthorizedAndBadIdIsInvalid() throws Exception {
    mockMvc.perform(delete("/api/v1/conversations/1")).andExpect(status().isUnauthorized());
    mockMvc
        .perform(delete("/api/v1/conversations/abc").with(user(String.valueOf(userId))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  private static MockHttpServletRequestBuilder deleteAs(long userId, long conversationId) {
    return delete("/api/v1/conversations/" + conversationId).with(user(String.valueOf(userId)));
  }

  /** One question with its answer in {@code answerStatus}. */
  private Long conversation(long owner, MessageStatus answerStatus) {
    Long id =
        tx.execute(
            s -> {
              Conversation c =
                  conversations.save(Conversation.single(owner, "질문", "langchain_v03", T0));
              c.appendMessages(2);
              messages.save(Message.question(c, owner, "질문", 1));
              messages.save(Message.pendingAnswer(c, owner, "req-" + System.nanoTime()));
              return c.getId();
            });
    jdbc.update(
        "UPDATE messages SET status = ? WHERE conversation_id = ? AND role = 'ASSISTANT'",
        answerStatus.name(),
        id);
    return id;
  }
}
