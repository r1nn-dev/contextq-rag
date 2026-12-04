package com.r1nn.contextq.chat.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import org.junit.jupiter.api.Test;

/** Stored conversation state and the user delete (db-design §3.6, api-spec §4.3). */
class ConversationStateTest {

  @Test
  void onlyActiveToDeletedIsAllowed() {
    for (ConversationState from : ConversationState.values()) {
      for (ConversationState to : ConversationState.values()) {
        boolean expected = from == ConversationState.ACTIVE && to == ConversationState.DELETED;
        assertThat(ConversationState.canTransition(from, to))
            .as(from + ">" + to)
            .isEqualTo(expected);
      }
    }
    assertThat(ConversationState.canTransition(null, ConversationState.DELETED)).isFalse();
  }

  @Test
  void deleteHidesTheConversationFromItsOwnerAndKeepsUpdatedAt() {
    Instant now = Instant.parse("2026-12-05T01:00:00Z");
    Conversation conversation = Conversation.single(7L, "질문", "langchain_v1x", now);
    assertThat(conversation.getState()).isEqualTo(ConversationState.ACTIVE);
    assertThat(conversation.isVisibleTo(7L)).isTrue();
    assertThat(conversation.isVisibleTo(8L)).isFalse();

    conversation.delete();

    assertThat(conversation.getState()).isEqualTo(ConversationState.DELETED);
    assertThat(conversation.isVisibleTo(7L)).isFalse();
    assertThat(conversation.isOwnedBy(7L)).isTrue();
    assertThat(conversation.getUpdatedAt()).isEqualTo(now);
    assertThatThrownBy(conversation::delete).isInstanceOf(IllegalStateException.class);
  }
}
