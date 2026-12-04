package com.r1nn.contextq.common.usage;

/**
 * Reads a member's usage for another domain (package-structure §1.3: cross-domain calls go through
 * {@code common/} interfaces). The chat domain owns the messages and implements it.
 */
public interface DailyUsageReader {

  /** Current value, not locked: quota decisions lock and count again on question accept. */
  DailyUsage today(Long userId);
}
