package com.r1nn.contextq.auth.service;

import com.r1nn.contextq.auth.dto.MeResponse;
import com.r1nn.contextq.auth.repository.UserRepository;
import com.r1nn.contextq.common.error.BusinessException;
import com.r1nn.contextq.common.error.ErrorCode;
import com.r1nn.contextq.common.usage.DailyUsageReader;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Read side of the account (api-spec §1.5). */
@Service
public class UserQueryService {

  private final UserRepository users;
  private final DailyUsageReader dailyUsage;

  public UserQueryService(UserRepository users, DailyUsageReader dailyUsage) {
    this.users = users;
    this.dailyUsage = dailyUsage;
  }

  /**
   * @throws BusinessException {@code AUTH_TOKEN_INVALID} when the token names no existing user
   */
  @Transactional(readOnly = true)
  public MeResponse me(Long userId) {
    return users
        .findById(userId)
        .map(user -> MeResponse.from(user, dailyUsage.today(user.getId())))
        .orElseThrow(() -> new BusinessException(ErrorCode.AUTH_TOKEN_INVALID));
  }
}
