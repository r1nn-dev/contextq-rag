package com.r1nn.contextq.chat.service;

import com.r1nn.contextq.chat.repository.MessageRepository;
import com.r1nn.contextq.common.usage.DailyUsage;
import com.r1nn.contextq.common.usage.DailyUsageReader;
import com.r1nn.contextq.global.config.QuotaProperties;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Daily question usage (policy §8.1): the KST day boundary for the quota check on accept and the
 * {@code usage} of {@code GET /api/v1/auth/me} (api-spec §1.5). Questions of deleted conversations
 * still count, because deleting keeps the messages (policy §6.1).
 */
@Service
public class DailyUsageService implements DailyUsageReader {

  static final ZoneId QUOTA_ZONE = ZoneId.of("Asia/Seoul");

  private final MessageRepository messages;
  private final QuotaProperties quota;
  private final Clock clock;

  public DailyUsageService(MessageRepository messages, QuotaProperties quota, Clock clock) {
    this.messages = messages;
    this.quota = quota;
    this.clock = clock;
  }

  /** KST midnight that starts the quota day containing {@code now}. */
  static Instant startOfDay(Instant now) {
    return now.atZone(QUOTA_ZONE).toLocalDate().atStartOfDay(QUOTA_ZONE).toInstant();
  }

  @Override
  @Transactional(readOnly = true)
  public DailyUsage today(Long userId) {
    Instant now = clock.instant();
    Instant start = startOfDay(now);
    Instant next =
        now.atZone(QUOTA_ZONE).toLocalDate().plusDays(1).atStartOfDay(QUOTA_ZONE).toInstant();
    return new DailyUsage(quota.daily(), messages.sumQuotaCostSince(userId, start), next);
  }
}
