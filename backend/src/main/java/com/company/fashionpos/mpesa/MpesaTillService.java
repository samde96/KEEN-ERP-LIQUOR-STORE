package com.company.fashionpos.mpesa;

import com.company.fashionpos.branch.BranchService;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PostConstruct;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class MpesaTillService {
  private final JdbcTemplate jdbc;
  private final BranchService branches;
  private final MpesaProperties mpesa;
  @Value("${app.mpesa.c2b-enabled:false}") private boolean enabled;
  @Value("${app.mpesa.c2b-branch-id:}") private String branchId;
  @Value("${app.mpesa.c2b-shortcode:}") private String shortcode;
  @Value("${app.mpesa.c2b-callback-token:}") private String callbackToken;

  public MpesaTillService(JdbcTemplate jdbc, BranchService branches, MpesaProperties mpesa) {
    this.jdbc = jdbc;
    this.branches = branches;
    this.mpesa = mpesa;
  }

  @PostConstruct
  void validateConfiguration() {
    if (!enabled) return;
    try {
      UUID.fromString(branchId);
      if (!mpesa.enabled() || !shortcode.matches("[0-9]{5,10}") || callbackToken.length() < 32
          || !callbackToken.matches("[A-Za-z0-9_-]+")) throw new IllegalArgumentException();
    } catch (RuntimeException invalid) {
      throw new IllegalArgumentException("C2B requires enabled M-Pesa, a branch ID, shortcode, and a callback token of at least 32 URL-safe characters");
    }
  }

  public boolean available(AuthenticatedUser user) {
    return enabled && mpesa.enabled() && user.organizationId().equals(mpesa.organizationId())
        && (user.branchIds().isEmpty() ? !user.isCashier() && !user.isHotelSalesManager() : user.branchIds().contains(UUID.fromString(branchId)));
  }

  public boolean validToken(String supplied) {
    return enabled && supplied != null && MessageDigest.isEqual(
        callbackToken.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8));
  }

  @Transactional
  public boolean receive(JsonNode payload) {
    String receipt = payload.path("TransID").asText("").trim().toUpperCase(Locale.ROOT);
    String account = payload.path("BusinessShortCode").asText("").trim();
    if (!receipt.matches("[A-Z0-9]{8,40}") || !account.equals(shortcode))
      throw new IllegalArgumentException("Invalid till payment identifier or shortcode");
    BigDecimal amount;
    Timestamp paidAt;
    try {
      amount = new BigDecimal(payload.path("TransAmount").asText());
      if (amount.signum() <= 0 || amount.scale() > 2 || amount.precision() > 16) throw new IllegalArgumentException();
      paidAt = Timestamp.from(LocalDateTime.parse(payload.path("TransTime").asText(),
          DateTimeFormatter.ofPattern("uuuuMMddHHmmss").withResolverStyle(ResolverStyle.STRICT))
          .atZone(ZoneId.of("Africa/Nairobi")).toInstant());
    } catch (RuntimeException invalid) {
      throw new IllegalArgumentException("Invalid till payment amount or timestamp");
    }
    UUID branch = UUID.fromString(branchId);
    Integer branchCount = jdbc.queryForObject("select count(*) from branches where id=? and organization_id=?", Integer.class, branch, mpesa.organizationId());
    if (branchCount == null || branchCount != 1) throw new IllegalStateException("C2B branch configuration is invalid");
    String rawPhone = payload.path("MSISDN").asText("");
    String digits = rawPhone.replaceAll("[^0-9]", "");
    String mask = (rawPhone.contains("*") || rawPhone.matches("(?:0|254|\\+254)[17]\\d{8}")) && digits.length() >= 3
        ? "***" + digits.substring(digits.length() - 3) : "";
    int inserted = jdbc.update("""
        insert into mpesa_till_payments(id, organization_id, branch_id, shortcode, receipt_number, amount, payer_mask, paid_at)
        values (?,?,?,?,?,?,?,?) on conflict (receipt_number) do nothing
        """, UUID.randomUUID(), mpesa.organizationId(), branch, shortcode, receipt, amount, mask, paidAt);
    if (inserted == 0) {
      Integer matches = jdbc.queryForObject("select count(*) from mpesa_till_payments where receipt_number=? and organization_id=? and branch_id=? and shortcode=? and amount=? and paid_at=?",
          Integer.class, receipt, mpesa.organizationId(), branch, shortcode, amount, paidAt);
      if (matches == null || matches != 1) {
        jdbc.update("update mpesa_till_payments set review_required=true where receipt_number=? and organization_id=? and branch_id=?", receipt, mpesa.organizationId(), branch);
        org.slf4j.LoggerFactory.getLogger(MpesaTillService.class).warn("Conflicting M-Pesa till notification marked for review");
        return false;
      }
    }
    return true;
  }

  public UUID configuredBranch() { return UUID.fromString(branchId); }

  public void authorize(AuthenticatedUser user, UUID requestedBranch) {
    if (!available(user) || !UUID.fromString(branchId).equals(requestedBranch))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Till payments are unavailable for this shop");
    branches.requireBranchAccess(user, requestedBranch);
  }

  @Transactional(readOnly = true)
  public List<Map<String, Object>> list(AuthenticatedUser user, UUID requestedBranch, String suppliedReceipt) {
    authorize(user, requestedBranch);
    String receipt = suppliedReceipt == null ? "" : suppliedReceipt.trim().toUpperCase(Locale.ROOT);
    if (!receipt.isEmpty() && !receipt.matches("[A-Z0-9]{8,40}")) throw new IllegalArgumentException("Invalid transaction code");
    return jdbc.queryForList("""
        select id, receipt_number as "receiptNumber", amount, payer_mask as "payerMask", paid_at as "paidAt", review_required as "reviewRequired"
        from mpesa_till_payments t where organization_id=? and branch_id=? and sale_id is null
          and (? <> '' or not review_required)
          and (? = '' or t.receipt_number=?)
          and not exists (select 1 from mpesa_transactions m where m.receipt_number=t.receipt_number)
          and not exists (select 1 from payments p where p.organization_id=t.organization_id and p.method='MPESA' and upper(trim(p.reference))=t.receipt_number)
        order by received_at desc limit 100
        """, user.organizationId(), requestedBranch, receipt, receipt, receipt);
  }
}
