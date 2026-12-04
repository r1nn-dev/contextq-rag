package com.r1nn.contextq.auth.dto;

import com.r1nn.contextq.auth.domain.User;
import com.r1nn.contextq.common.usage.DailyUsage;
import java.time.Instant;

/**
 * {@code GET /api/v1/auth/me} data (api-spec §1.5).
 *
 * @param usage today's question usage for the account screen
 */
public record MeResponse(
    Long userId, String email, String role, Instant createdAt, DailyUsage usage) {

  public static MeResponse from(User user, DailyUsage usage) {
    return new MeResponse(
        user.getId(), user.getEmail(), user.getRole().name(), user.getCreatedAt(), usage);
  }
}
