package com.company.fashionpos.shared.audit;

import com.company.fashionpos.shared.security.AuthenticatedUser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.LinkedHashMap;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditEventService {

  private final JdbcTemplate jdbcTemplate;
  private static final ObjectMapper JSON = new ObjectMapper();

  public AuditEventService(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  @Transactional
  public void record(
      AuthenticatedUser user,
      UUID branchId,
      String action,
      String targetType,
      UUID targetId,
      Map<String, Object> metadata) {
    jdbcTemplate.update(
        """
        insert into audit_events (
          id,
          organization_id,
          branch_id,
          actor_user_id,
          action,
          target_type,
          target_id,
          metadata_json,
          outcome,
          created_at
        )
        values (?, ?, ?, ?, ?, ?, ?, cast(? as json), 'SUCCESS', now())
        """,
        UUID.randomUUID(),
        user.organizationId(),
        branchId,
        user.userId(),
        action,
        targetType,
        targetId,
        toJson(withActorRoles(user, metadata)));
  }

  private Map<String, Object> withActorRoles(AuthenticatedUser user, Map<String, Object> metadata) {
    Map<String, Object> result = new LinkedHashMap<>(metadata == null ? Map.of() : metadata);
    if (!user.roleKeys().isEmpty()) result.put("actorRoleKeys", String.join(",", user.roleKeys().stream().sorted().toList()));
    return result;
  }

  /** Records attempts only for matching active accounts; unknown names have no reliable tenant. */
  @Transactional(propagation = org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
  public void recordFailedSignIn(String email) {
    jdbcTemplate.update(
        """
        insert into audit_events (id, organization_id, branch_id, actor_user_id, action,
          target_type, target_id, metadata_json, outcome, created_at)
        select gen_random_uuid(), organization_id, null, null, 'SIGN_IN_FAILED',
          'AUTHENTICATION', id, cast(? as json), 'FAILURE', now()
        from users where lower(email) = lower(?) and status = 'ACTIVE'
        """, toJson(Map.of("attemptedAccount", email)), email);
  }

  private String toJson(Map<String, Object> metadata) {
    try {
      return JSON.writeValueAsString(metadata == null ? Map.of() : metadata);
    } catch (JsonProcessingException exception) {
      throw new IllegalArgumentException("Audit details could not be serialized", exception);
    }
  }
}
