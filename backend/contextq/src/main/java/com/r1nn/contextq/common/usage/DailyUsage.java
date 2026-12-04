package com.r1nn.contextq.common.usage;

import java.time.Instant;

/**
 * Today's question usage of one member (api-spec §1.5 {@code usage}, policy §8.1).
 *
 * @param dailyLimit questions per KST day (admins have the same limit)
 * @param usedToday sum of today's question cost; a compare question counts 2
 * @param resetsAt next KST midnight
 */
public record DailyUsage(int dailyLimit, long usedToday, Instant resetsAt) {}
