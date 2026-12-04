package com.r1nn.contextq.chat.service;

import com.r1nn.contextq.chat.domain.Conversation;
import com.r1nn.contextq.chat.repository.ConversationRepository;
import com.r1nn.contextq.chat.repository.MessageRepository;
import com.r1nn.contextq.common.error.BusinessException;
import com.r1nn.contextq.common.error.ErrorCode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * User delete of a conversation (api-spec §4.3, policy §6.1). Only the conversation row changes
 * state; messages and sources stay for today's usage and the admin request log.
 */
@Service
public class ConversationDeleteService {

  private static final Logger log = LoggerFactory.getLogger(ConversationDeleteService.class);

  private final ConversationRepository conversations;
  private final MessageRepository messages;

  public ConversationDeleteService(
      ConversationRepository conversations, MessageRepository messages) {
    this.conversations = conversations;
    this.messages = messages;
  }

  /**
   * Locks the row like question acceptance does (INV-11), so a delete and a new question to the
   * same conversation cannot both succeed.
   *
   * @throws BusinessException {@code CONVERSATION_NOT_FOUND} for missing, foreign and already
   *     deleted conversations (INV-14); {@code CONVERSATION_BUSY} while an answer is in progress
   */
  @Transactional
  public void delete(Long userId, Long conversationId) {
    Conversation conversation =
        conversations
            .findByIdForUpdate(conversationId)
            .filter(found -> found.isVisibleTo(userId))
            .orElseThrow(() -> new BusinessException(ErrorCode.CONVERSATION_NOT_FOUND));
    if (messages.countInProgress(conversation.getId()) > 0) {
      throw new BusinessException(ErrorCode.CONVERSATION_BUSY);
    }
    conversation.delete();
    log.info("conversation_deleted conversationId={}", conversation.getId());
  }
}
