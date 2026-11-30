package com.r1nn.contextq.chat.service;

import com.r1nn.contextq.chat.dto.ConversationDetailResponse;
import com.r1nn.contextq.chat.dto.ConversationSummaryResponse;
import com.r1nn.contextq.common.error.BusinessException;
import com.r1nn.contextq.common.response.CursorResponse;
import java.time.Instant;
import org.springframework.stereotype.Service;

/**
 * Conversation history of the caller (api-spec §4, policy §6.1). Only the owner's rows are read;
 * there is no admin path to other users' conversations.
 *
 * <p>Not transactional on purpose: the source catalog may call ai-server when its cache has
 * expired, and that HTTP call must not hold a DB connection or transaction (package structure §1).
 * The catalog is fetched first, then {@link ConversationReader} reads the DB in its own read-only
 * transaction.
 */
@Service
public class ConversationQueryService {

  /** Page size cap of the list (api-spec §4.1). */
  public static final int MAX_PAGE_SIZE = 20;

  private final ConversationReader reader;
  private final SourceCatalog sourceCatalog;

  public ConversationQueryService(ConversationReader reader, SourceCatalog sourceCatalog) {
    this.reader = reader;
    this.sourceCatalog = sourceCatalog;
  }

  /**
   * Owner's conversations, newest {@code updated_at} first.
   *
   * @param before cursor; null for the first page
   * @param size 1..{@link #MAX_PAGE_SIZE} (validated by the controller)
   */
  public CursorResponse<ConversationSummaryResponse> list(Long userId, Instant before, int size) {
    return reader.list(userId, before, size, catalog());
  }

  /**
   * One conversation with all messages oldest first and their cited sources (api-spec §4.2).
   *
   * @throws BusinessException {@code CONVERSATION_NOT_FOUND} for missing and foreign conversations
   *     alike, so ownership is not revealed (INV-14)
   */
  public ConversationDetailResponse detail(Long userId, Long conversationId) {
    return reader.detail(userId, conversationId, catalog());
  }

  /** Null catalog (ai-server down, nothing cached) still answers; labels fall back (§4.1). */
  private CatalogView catalog() {
    return CatalogView.of(sourceCatalog.currentOrNull());
  }
}
