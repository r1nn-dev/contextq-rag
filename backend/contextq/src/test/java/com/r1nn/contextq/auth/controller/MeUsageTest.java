package com.r1nn.contextq.auth.controller;

import static com.r1nn.contextq.support.ChatStreamTestSupport.newUser;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.r1nn.contextq.TestcontainersConfiguration;
import com.r1nn.contextq.chat.domain.Conversation;
import com.r1nn.contextq.chat.domain.Message;
import com.r1nn.contextq.chat.repository.ConversationRepository;
import com.r1nn.contextq.chat.repository.MessageRepository;
import com.r1nn.contextq.support.FixedClockConfiguration;
import com.r1nn.contextq.support.MutableClock;
import java.sql.Timestamp;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** {@code usage} of {@code GET /api/v1/auth/me} (api-spec §1.5, policy §8.1 KST day). */
@Import({TestcontainersConfiguration.class, FixedClockConfiguration.class})
@SpringBootTest
@AutoConfigureMockMvc
class MeUsageTest {

  /** 19:00 KST on 2026-12-05. */
  static final Instant NOW = Instant.parse("2026-12-05T10:00:00Z");

  @Autowired private MockMvc mockMvc;
  @Autowired private MutableClock clock;
  @Autowired private ConversationRepository conversations;
  @Autowired private MessageRepository messages;
  @Autowired private TransactionTemplate tx;
  @Autowired private JdbcTemplate jdbc;

  @Test
  void usageCountsTodaysQuestionCostInKst() throws Exception {
    clock.set(NOW);
    long userId = newUser(jdbc);
    question(userId, 1, Instant.parse("2026-12-05T00:00:00Z")); // 09:00 KST today
    question(userId, 2, Instant.parse("2026-12-04T15:00:00Z")); // compare, 00:00 KST today
    question(userId, 1, Instant.parse("2026-12-04T14:59:59Z")); // 23:59:59 KST yesterday

    mockMvc
        .perform(get("/api/v1/auth/me").with(user(String.valueOf(userId))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.userId").value(userId))
        .andExpect(jsonPath("$.data.usage.dailyLimit").value(100))
        .andExpect(jsonPath("$.data.usage.usedToday").value(3))
        .andExpect(jsonPath("$.data.usage.resetsAt").value("2026-12-05T15:00:00Z"));
  }

  @Test
  void newAccountHasNoUsage() throws Exception {
    clock.set(NOW);
    long userId = newUser(jdbc);

    mockMvc
        .perform(get("/api/v1/auth/me").with(user(String.valueOf(userId))))
        .andExpect(jsonPath("$.data.usage.usedToday").value(0));
  }

  private void question(long owner, int cost, Instant at) {
    Long id =
        tx.execute(
            s -> {
              Conversation c =
                  conversations.save(Conversation.single(owner, "질문", "langchain_v03", at));
              c.appendMessages(2);
              return messages.save(Message.question(c, owner, "질문", cost)).getId();
            });
    jdbc.update("UPDATE messages SET created_at = ? WHERE id = ?", Timestamp.from(at), id);
  }
}
