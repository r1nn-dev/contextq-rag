package com.r1nn.contextq.chat.service;

import com.r1nn.contextq.chat.domain.Conversation;
import com.r1nn.contextq.chat.domain.ConversationState;
import com.r1nn.contextq.chat.domain.Message;
import com.r1nn.contextq.chat.domain.MessageRole;
import com.r1nn.contextq.chat.domain.MessageSource;
import com.r1nn.contextq.chat.dto.ConversationDetailResponse;
import com.r1nn.contextq.chat.dto.ConversationDetailResponse.AssistantMessage;
import com.r1nn.contextq.chat.dto.ConversationDetailResponse.MessageItem;
import com.r1nn.contextq.chat.dto.ConversationDetailResponse.UserMessage;
import com.r1nn.contextq.chat.dto.ConversationSummaryResponse;
import com.r1nn.contextq.chat.repository.ConversationRepository;
import com.r1nn.contextq.chat.repository.MessageRepository;
import com.r1nn.contextq.chat.repository.MessageSourceRepository;
import com.r1nn.contextq.common.error.BusinessException;
import com.r1nn.contextq.common.error.ErrorCode;
import com.r1nn.contextq.common.response.CursorResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * DB side of the conversation history (api-spec §4). The source catalog arrives as an argument so
 * that the ai-server call behind it happens before the read-only transaction opens (package
 * structure §1: outbound HTTP runs outside any transaction). Callers go through {@link
 * ConversationQueryService}.
 */
@Service
public class ConversationReader {

  private final ConversationRepository conversations;
  private final MessageRepository messages;
  private final MessageSourceRepository sources;

  public ConversationReader(
      ConversationRepository conversations,
      MessageRepository messages,
      MessageSourceRepository sources) {
    this.conversations = conversations;
    this.messages = messages;
    this.sources = sources;
  }

  /**
   * Owner's conversations, newest {@code updated_at} first.
   *
   * <p>One extra row is read to know whether another page exists. The cursor is the last returned
   * row's {@code updatedAt} at full precision, so the strict {@code <} of the next page does not
   * repeat it.
   *
   * @param before cursor; null for the first page
   * @param size 1..{@link ConversationQueryService#MAX_PAGE_SIZE} (validated by the controller)
   */
  @Transactional(readOnly = true)
  public CursorResponse<ConversationSummaryResponse> list(
      Long userId, Instant before, int size, CatalogView catalog) {
    Limit limit = Limit.of(size + 1);
    List<Conversation> rows =
        before == null
            ? conversations.findByUserIdAndStateOrderByUpdatedAtDescIdDesc(
                userId, ConversationState.ACTIVE, limit)
            : conversations.findByUserIdAndStateAndUpdatedAtBeforeOrderByUpdatedAtDescIdDesc(
                userId, ConversationState.ACTIVE, before, limit);
    boolean hasNext = rows.size() > size;
    List<Conversation> page = hasNext ? rows.subList(0, size) : rows;
    List<ConversationSummaryResponse> items =
        page.stream()
            .map(
                c ->
                    ConversationSummaryResponse.from(c, catalog.versionLabel(c), catalog.status(c)))
            .toList();
    String cursor = hasNext ? page.getLast().getUpdatedAt().toString() : null;
    return new CursorResponse<>(items, cursor, hasNext);
  }

  /**
   * One conversation with all messages oldest first and their cited sources (api-spec §4.2).
   *
   * <p>Three queries regardless of the message count: conversation, messages, sources.
   *
   * @throws BusinessException {@code CONVERSATION_NOT_FOUND} for missing, foreign and deleted
   *     conversations alike, so neither ownership nor deletion is revealed (INV-14, §4.3)
   */
  @Transactional(readOnly = true)
  public ConversationDetailResponse detail(Long userId, Long conversationId, CatalogView catalog) {
    Conversation c =
        conversations
            .findById(conversationId)
            .filter(found -> found.isVisibleTo(userId))
            .orElseThrow(() -> new BusinessException(ErrorCode.CONVERSATION_NOT_FOUND));
    String versionLabel = catalog.versionLabel(c);
    Map<Long, List<MessageSource>> cited =
        sources.findByMessage_Conversation_IdOrderByIdAsc(c.getId()).stream()
            .collect(Collectors.groupingBy(s -> s.getMessage().getId()));
    List<MessageItem> items =
        messages.findByConversation_IdOrderByCreatedAtAscIdAsc(c.getId()).stream()
            .map(m -> item(m, versionLabel, cited.getOrDefault(m.getId(), List.of())))
            .toList();
    return ConversationDetailResponse.of(c, catalog.status(c), items);
  }

  private static MessageItem item(Message m, String versionLabel, List<MessageSource> cited) {
    return m.getRole() == MessageRole.USER
        ? UserMessage.from(m)
        : AssistantMessage.from(m, versionLabel, cited);
  }
}
