package com.r1nn.contextq.chat.domain;

/**
 * Stored conversation state, column {@code conversations.status} (db-design §3.6, policy §10).
 *
 * <p>{@code ACTIVE → DELETED} on user delete (api-spec §4.3); there is no way back. Not to be
 * confused with the derived {@link ConversationStatus} ({@code OPEN}/{@code READ_ONLY}), which only
 * applies to ACTIVE conversations.
 */
public enum ConversationState {
  ACTIVE,
  DELETED;

  /** Whether {@code from → to} is a row of db-design §3.6 상태값. */
  public static boolean canTransition(ConversationState from, ConversationState to) {
    return from == ACTIVE && to == DELETED;
  }
}
