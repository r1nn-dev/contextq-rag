package com.r1nn.contextq.chat.service;

import static com.r1nn.contextq.support.ChatStreamTestSupport.newUser;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;

import com.r1nn.contextq.TestcontainersConfiguration;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * The source catalog may call ai-server, so history queries must fetch it outside any transaction
 * (package structure §1). The spy records whether a transaction was open at the call.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ConversationQueryTransactionTest {

  @MockitoSpyBean private SourceCatalog sourceCatalog;
  @Autowired private ConversationQueryService queryService;
  @Autowired private JdbcTemplate jdbc;

  private final List<Boolean> txOpenAtCatalogCall = new ArrayList<>();
  private long userId;

  @BeforeEach
  void setUp() {
    txOpenAtCatalogCall.clear();
    doAnswer(
            invocation -> {
              txOpenAtCatalogCall.add(
                  TransactionSynchronizationManager.isActualTransactionActive());
              return null; // ai-server down and nothing cached: views must still answer
            })
        .when(sourceCatalog)
        .currentOrNull();
    userId = newUser(jdbc);
  }

  @Test
  void listFetchesCatalogOutsideTransaction() {
    queryService.list(userId, null, ConversationQueryService.MAX_PAGE_SIZE);

    assertThat(txOpenAtCatalogCall).containsExactly(false);
  }

  @Test
  void detailFetchesCatalogOutsideTransaction() {
    Long conversationId =
        jdbc.queryForObject(
            "INSERT INTO conversations (user_id, title, mode, source_key, message_count, status,"
                + " created_at, updated_at) VALUES (?, 'q', 'SINGLE', 'langchain_v03', 0, 'ACTIVE',"
                + " now(), now()) RETURNING id",
            Long.class,
            userId);

    queryService.detail(userId, conversationId);

    assertThat(txOpenAtCatalogCall).containsExactly(false);
  }
}
